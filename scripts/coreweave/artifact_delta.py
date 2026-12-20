#!/usr/bin/env python3
"""Bounded, exact binary deltas for immutable artifacts already present at a peer.

This only changes transport. The receiver must supply the target size and SHA256
from its independently bound actor manifest; reconstructed bytes retain identity.
Uses the standard library so the receiver needs neither Torch nor NumPy.
"""
from __future__ import annotations
import argparse, hashlib, json, os, re, stat, struct, sys, tempfile, uuid, zlib
from pathlib import Path

CHUNK=1024*1024
SCHEMA='natlang.artifact-xor-zlib/1'

# Lossless streaming XOR+zstd transfer container (folded from lossless_file_transfer.py)
MAGIC = b'NATLANG-XOR-ZSTD\x00\x01'
LOSSLESS_SCHEMA = 'natlang.lossless-byte-transfer/1'
BLOCK_BYTES = 8 << 20
MAX_HEADER_BYTES = 64 << 10

# GGUF base-model byte-layout XOR basis (folded from gguf_basis.py)
GGUF_BASIS_SCHEMA = 'natlang.gguf-basis-layout/1'
GGUF_BASIS_BLOCK = 8 << 20


def identity(path):
    s=Path(path).stat()
    return (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)


def digest_file(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(CHUNK),b''):h.update(block)
    return h.hexdigest()


def xor_bytes(value, base):
    return (int.from_bytes(value,'little') ^ int.from_bytes(base.ljust(len(value),b'\0'),'little')).to_bytes(len(value),'little')


def publish(pending, target):
    # No replacement of an independently created or already valid artifact.
    os.link(pending,target);Path(pending).unlink()
    fd=os.open(Path(target).parent,os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)


def build(base, target, out):
    base,target=Path(base).resolve(strict=True),Path(target).resolve(strict=True)
    out=Path(out).resolve();out.mkdir(parents=True,exist_ok=True)
    delta,receipt=out/'delta.zlib',out/'receipt.json'
    if delta.exists() or receipt.exists():raise ValueError('delta publication already exists')
    before=[identity(base),identity(target)]
    if min(before[0][2],before[1][2])<=0:raise ValueError('delta inputs must be nonempty')
    old_hash,new_hash,delta_hash=hashlib.sha256(),hashlib.sha256(),hashlib.sha256()
    compressor=zlib.compressobj(level=1)
    fd,pending=tempfile.mkstemp(prefix='.delta-',dir=out)
    try:
        with os.fdopen(fd,'wb') as writer,base.open('rb') as a,target.open('rb') as b:
            def emit(data):
                writer.write(data);delta_hash.update(data)
            for new in iter(lambda:b.read(CHUNK),b''):
                old=a.read(len(new));old_hash.update(old);new_hash.update(new)
                emit(compressor.compress(xor_bytes(new,old)))
            for old in iter(lambda:a.read(CHUNK),b''):old_hash.update(old)
            emit(compressor.flush());writer.flush();os.fsync(writer.fileno())
        if [identity(base),identity(target)]!=before:raise ValueError('delta input changed during encoding')
        size=Path(pending).stat().st_size
        value={'schema':SCHEMA,'base':{'sha256':old_hash.hexdigest(),'bytes':before[0][2]},
            'target':{'sha256':new_hash.hexdigest(),'bytes':before[1][2]},
            'delta':{'path':delta.name,'sha256':delta_hash.hexdigest(),'bytes':size},
            'ratio':size/before[1][2]}
        publish(pending,delta)
        fd,meta=tempfile.mkstemp(prefix='.receipt-',dir=out)
        try:
            with os.fdopen(fd,'w') as stream:
                json.dump(value,stream,sort_keys=True,indent=2);stream.write('\n');stream.flush();os.fsync(stream.fileno())
            publish(meta,receipt)
        finally:Path(meta).unlink(missing_ok=True)
        return {'path':str(receipt),'sha256':digest_file(receipt),**value}
    finally:Path(pending).unlink(missing_ok=True)


def apply(base, manifest, out, *, expected_sha256, expected_bytes, min_free_bytes=0):
    if not re.fullmatch('[0-9a-f]{64}',expected_sha256) or type(expected_bytes) is not int or expected_bytes<=0:
        raise ValueError('receiver requires an independently bound target identity')
    base,manifest=Path(base).resolve(strict=True),Path(manifest).resolve(strict=True)
    raw=manifest.read_bytes();value=json.loads(raw)
    if value.get('schema')!=SCHEMA or value.get('target')!={'sha256':expected_sha256,'bytes':expected_bytes}:
        raise ValueError('delta target differs from receiver binding')
    ref=value['delta'];name=ref['path']
    if not isinstance(name,str) or Path(name).name!=name or name in ('.','..'):
        raise ValueError('delta path must be one local filename')
    delta=manifest.parent/name;out=Path(out).absolute()
    if out.exists() or out.is_symlink():raise ValueError('refusing to replace an existing artifact')
    before=[identity(base),identity(delta),identity(manifest)]
    if before[0][2]!=value['base']['bytes'] or digest_file(base)!=value['base']['sha256']:
        raise ValueError('delta base differs from its binding')
    if before[1][2]!=ref['bytes']:raise ValueError('delta payload size differs')
    out.parent.mkdir(parents=True,exist_ok=True);free=os.statvfs(out.parent)
    if free.f_bavail*free.f_frsize<expected_bytes+min_free_bytes:raise ValueError('insufficient artifact reconstruction headroom')
    fd,pending=tempfile.mkstemp(prefix='.reconstruct-',dir=out.parent)
    decoder=zlib.decompressobj();h,dh=hashlib.sha256(),hashlib.sha256();count=0
    try:
        with os.fdopen(fd,'wb') as writer,base.open('rb') as a,delta.open('rb') as source:
            for compressed in iter(lambda:source.read(CHUNK),b''):
                dh.update(compressed)
                while compressed:
                    decoded=decoder.decompress(compressed,min(CHUNK,expected_bytes-count+1))
                    compressed=decoder.unconsumed_tail
                    if decoder.unused_data:raise ValueError('trailing compressed payload')
                    count+=len(decoded)
                    if count>expected_bytes:raise ValueError('delta exceeds receiver size bound')
                    actual=xor_bytes(decoded,a.read(len(decoded)));h.update(actual);writer.write(actual)
            if not decoder.eof or count!=expected_bytes:raise ValueError('incomplete reconstructed artifact')
            if h.hexdigest()!=expected_sha256 or dh.hexdigest()!=ref['sha256']:
                raise ValueError('reconstructed artifact or delta hash differs')
            writer.flush();os.fsync(writer.fileno())
        if [identity(base),identity(delta),identity(manifest)]!=before or manifest.read_bytes()!=raw:
            raise ValueError('delta input changed during reconstruction')
        if digest_file(pending)!=expected_sha256:
            raise ValueError('reconstructed artifact failed stored-byte readback')
        publish(pending,out)
        return {'path':str(out),'sha256':h.hexdigest(),'bytes':count,'delta_sha256':dh.hexdigest()}
    finally:Path(pending).unlink(missing_ok=True)


def _lossless_identity(value):
    if (not isinstance(value, dict) or set(value) != {'sha256', 'bytes'}
            or not isinstance(value.get('sha256'), str)
            or not re.fullmatch('[0-9a-f]{64}', value['sha256'])
            or type(value.get('bytes')) is not int or value['bytes'] < 0):
        raise ValueError('lossless transfer requires exact content identities')
    return value


def _lossless_stamp(path, value_identity):
    path = Path(path).resolve(strict=True)
    value = path.stat()
    if not stat.S_ISREG(value.st_mode) or value.st_size != value_identity['bytes']:
        raise ValueError('lossless input size or file kind differs')
    return path, (value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns)


def _lossless_unchanged(path, before):
    value = path.stat()
    if before != (value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns):
        raise ValueError('lossless input changed during processing')


def _lossless_block_size(value):
    if type(value) is not int or not 0 < value <= 64 << 20:
        raise ValueError('lossless block size exceeds bounded decoder memory')
    return value


def _lossless_xor(left, right):
    import numpy as np
    if len(right) < len(left):
        right += b'\0' * (len(left) - len(right))
    return np.bitwise_xor(np.frombuffer(left, dtype=np.uint8),
                          np.frombuffer(right, dtype=np.uint8)).tobytes()


class _HashStream:
    def __init__(self, stream):
        self.stream = stream
        self.digest = hashlib.sha256()
        self.size = 0

    def read(self, size=-1):
        data = self.stream.read(size)
        self.digest.update(data)
        self.size += len(data)
        return data

    def write(self, data):
        count = self.stream.write(data)
        if count != len(data):
            raise OSError('short lossless artifact write')
        self.digest.update(data)
        self.size += count
        return count

    def flush(self):
        self.stream.flush()

    def identity(self):
        return {'sha256': self.digest.hexdigest(), 'bytes': self.size}


def _lossless_output(path, inputs):
    path = Path(path).absolute()
    if path.exists() or path.is_symlink():
        raise FileExistsError(path)
    if any(path.resolve() == value for value in inputs):
        raise ValueError('lossless output aliases an input')
    path.parent.mkdir(parents=True, exist_ok=True)
    return path, path.with_name('.' + path.name + '.pending-' + uuid.uuid4().hex)


def _lossless_publish(pending, destination):
    # The finished, synced artifact is immutable before its CAS publication.
    os.chmod(pending, 0o444)
    os.link(pending, destination)
    pending.unlink()
    descriptor = os.open(destination.parent, os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def encode(target, basis, destination, *, target_identity, basis_identity,
           block_bytes=BLOCK_BYTES, compression_level=3, progress=None):
    """Stream-encode an identity-bound XOR+zstd delta container."""
    import zstandard as zstd
    target_identity, basis_identity = _lossless_identity(target_identity), _lossless_identity(basis_identity)
    block_bytes = _lossless_block_size(block_bytes)
    target, target_stamp = _lossless_stamp(target, target_identity)
    basis, basis_stamp = _lossless_stamp(basis, basis_identity)
    destination, pending = _lossless_output(destination, (target, basis))
    header = {'schema': LOSSLESS_SCHEMA, 'target': target_identity, 'basis': basis_identity,
              'codec': 'xor-zstd', 'block_bytes': block_bytes}
    raw = json.dumps(header, sort_keys=True, separators=(',', ':')).encode()
    try:
        with target.open('rb') as source, basis.open('rb') as reference, pending.open('xb') as file:
            original, base, output = _HashStream(source), _HashStream(reference), _HashStream(file)
            output.write(MAGIC + struct.pack('>I', len(raw)) + raw)
            with zstd.ZstdCompressor(level=compression_level).stream_writer(output, closefd=False) as compressor:
                while chunk := original.read(block_bytes):
                    compressor.write(_lossless_xor(chunk, base.read(len(chunk))))
                    if progress:
                        progress({'target_bytes': original.size, 'basis_bytes': base.size,
                                  'container_bytes': output.size})
            while base.read(block_bytes):
                pass
            if original.identity() != target_identity or base.identity() != basis_identity:
                raise ValueError('lossless source or basis content differs')
            _lossless_unchanged(target, target_stamp)
            _lossless_unchanged(basis, basis_stamp)
            output.flush()
            os.fsync(file.fileno())
            container_identity = output.identity()
        _lossless_publish(pending, destination)
        return {'path': str(destination), 'identity': container_identity, 'manifest': header}
    finally:
        pending.unlink(missing_ok=True)


def _lossless_header(source):
    if source.read(len(MAGIC)) != MAGIC:
        raise ValueError('unknown lossless artifact encoding')
    raw_size = source.read(4)
    if len(raw_size) != 4:
        raise ValueError('truncated lossless header length')
    size = struct.unpack('>I', raw_size)[0]
    if not 0 < size <= MAX_HEADER_BYTES:
        raise ValueError('lossless header size is invalid')
    raw = source.read(size)
    if len(raw) != size:
        raise ValueError('truncated lossless header')
    value = json.loads(raw)
    if (not isinstance(value, dict) or set(value) != {'schema', 'target', 'basis', 'codec', 'block_bytes'}
            or value['schema'] != LOSSLESS_SCHEMA or value['codec'] != 'xor-zstd'):
        raise ValueError('lossless manifest schema differs')
    _lossless_identity(value['target'])
    _lossless_identity(value['basis'])
    _lossless_block_size(value['block_bytes'])
    return value


def _lossless_restore(container, basis, *, container_identity, target_identity, basis_identity,
                      sink=None, block_bytes=BLOCK_BYTES, progress=None):
    import zstandard as zstd
    container_identity = _lossless_identity(container_identity)
    target_identity, basis_identity = _lossless_identity(target_identity), _lossless_identity(basis_identity)
    block_bytes = _lossless_block_size(block_bytes)
    container, container_stamp = _lossless_stamp(container, container_identity)
    basis, basis_stamp = _lossless_stamp(basis, basis_identity)
    target_hash, target_size = hashlib.sha256(), 0
    with container.open('rb') as encoded, basis.open('rb') as reference:
        source, base = _HashStream(encoded), _HashStream(reference)
        header = _lossless_header(source)
        if header['target'] != target_identity or header['basis'] != basis_identity:
            raise ValueError('lossless manifest does not bind the selected target and basis')
        with zstd.ZstdDecompressor(max_window_size=64 << 20).stream_reader(
                source, read_across_frames=True, closefd=False) as decoder:
            while target_size < target_identity['bytes']:
                chunk = decoder.read(min(block_bytes, target_identity['bytes'] - target_size))
                if not chunk:
                    raise ValueError('lossless target stream is incomplete')
                restored = _lossless_xor(chunk, base.read(len(chunk)))
                target_hash.update(restored)
                target_size += len(restored)
                if sink is not None:
                    if sink.write(restored) != len(restored):
                        raise OSError('short restored artifact write')
                if progress:
                    progress({'target_bytes': target_size, 'basis_bytes': base.size,
                              'container_bytes': source.size})
            if decoder.read(1):
                raise ValueError('lossless stream exceeds its declared target')
        while base.read(block_bytes):
            pass
        while source.read(block_bytes):
            pass
        if (source.identity() != container_identity or base.identity() != basis_identity
                or {'sha256': target_hash.hexdigest(), 'bytes': target_size} != target_identity):
            raise ValueError('lossless container, basis or restored target identity differs')
        _lossless_unchanged(container, container_stamp)
        _lossless_unchanged(basis, basis_stamp)
    return {'identity': target_identity, 'manifest': header, 'exact_reconstruction': True}


def verify(container, basis, **kwargs):
    """Verify the entire lossless reconstruction without allocating a second full file."""
    return _lossless_restore(container, basis, **kwargs)


def decode(container, basis, destination, **kwargs):
    """Publish only a fully authenticated, byte-identical reconstructed artifact."""
    inputs = tuple(Path(path).resolve(strict=True) for path in (container, basis))
    destination, pending = _lossless_output(destination, inputs)
    try:
        with pending.open('xb') as stream:
            result = _lossless_restore(container, basis, sink=stream, **kwargs)
            stream.flush()
            os.fsync(stream.fileno())
        _lossless_publish(pending, destination)
        return {**result, 'path': str(destination)}
    finally:
        pending.unlink(missing_ok=True)


def write_gguf_basis(layout, base, out):
    """Write the GGUF XOR basis described by `layout` from `base` into `out`; returns its sha256."""
    digest = hashlib.sha256()
    position = 0
    with open(base, 'rb') as source, open(out, 'wb') as sink:
        def emit(data):
            nonlocal position
            sink.write(data)
            digest.update(data)
            position += len(data)

        def zeros(count):
            while count:
                chunk = min(count, GGUF_BASIS_BLOCK)
                emit(bytes(chunk))
                count -= chunk

        for base_offset, target_offset, size in layout['copies']:
            if target_offset < position:
                raise ValueError('layout copies overlap or are unsorted')
            zeros(target_offset - position)
            source.seek(base_offset)
            remaining = size
            while remaining:
                chunk = source.read(min(remaining, GGUF_BASIS_BLOCK))
                if not chunk:
                    raise ValueError('base GGUF is shorter than the layout')
                emit(chunk)
                remaining -= len(chunk)
        zeros(layout['basis']['bytes'] - position)
        sink.flush()
        os.fsync(sink.fileno())
    return digest.hexdigest()


def make_gguf_basis_layout(base, trained):
    """Construct a base-model byte-layout XOR basis descriptor for a trained GGUF."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / '.development-source-snapshots' /
                           'llama.cpp-a6401bbd' / 'gguf-py'))
    from gguf import GGUFReader
    base_tensors = {tensor.name: tensor for tensor in GGUFReader(base).tensors}
    copies, missing = [], []
    for tensor in sorted(GGUFReader(trained).tensors, key=lambda t: t.data_offset):
        match = base_tensors.get(tensor.name)
        if match is None or match.n_bytes != tensor.n_bytes:
            missing.append(tensor.name)
            continue
        copies.append([int(match.data_offset), int(tensor.data_offset), int(tensor.n_bytes)])
    with open(base, 'rb') as base_fh:
        base_sha = hashlib.file_digest(base_fh, 'sha256').hexdigest()
    return {'schema': GGUF_BASIS_SCHEMA, 'base': {'sha256': base_sha, 'bytes': os.path.getsize(base)},
            'copies': copies, 'zero_tensors': missing,
            'basis': {'sha256': None, 'bytes': os.path.getsize(trained)}}


write_basis = write_gguf_basis
make_layout = make_gguf_basis_layout


def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
    b=sub.add_parser('build');b.add_argument('--base',required=True);b.add_argument('--target',required=True);b.add_argument('--out',required=True)
    a=sub.add_parser('apply');a.add_argument('--base',required=True);a.add_argument('--manifest',required=True);a.add_argument('--out',required=True)
    a.add_argument('--expected-sha256',required=True);a.add_argument('--expected-bytes',required=True,type=int);a.add_argument('--min-free-bytes',type=int,default=0)
    gl=sub.add_parser('gguf-layout',help='build a GGUF byte-layout XOR basis descriptor')
    gl.add_argument('base');gl.add_argument('trained');gl.add_argument('out')
    gl.add_argument('--basis-out',help='also keep the built basis here (else removed after hashing)')
    gb=sub.add_parser('gguf-build',help='materialize a verified GGUF XOR basis from a layout descriptor')
    gb.add_argument('layout');gb.add_argument('base');gb.add_argument('out')
    args=p.parse_args()
    if args.command=='build':
        print(json.dumps(build(args.base,args.target,args.out)),flush=True)
    elif args.command=='apply':
        print(json.dumps(apply(args.base,args.manifest,args.out,expected_sha256=args.expected_sha256,
                               expected_bytes=args.expected_bytes,min_free_bytes=args.min_free_bytes)),flush=True)
    elif args.command=='gguf-layout':
        layout=make_gguf_basis_layout(args.base,args.trained)
        basis=args.basis_out or f'{args.out}.basis.tmp'
        layout['basis']['sha256']=write_gguf_basis(layout,args.base,basis)
        if not args.basis_out:os.unlink(basis)
        Path(args.out).write_text(json.dumps(layout)+'\n')
        print(json.dumps({'basis':layout['basis'],'copies':len(layout['copies']),'zero_tensors':layout['zero_tensors']}),flush=True)
    elif args.command=='gguf-build':
        layout=json.loads(Path(args.layout).read_text())
        if layout.get('schema')!=GGUF_BASIS_SCHEMA:raise SystemExit('not a GGUF basis layout')
        with open(args.base,'rb') as base_fh:
            base_id={'sha256':hashlib.file_digest(base_fh,'sha256').hexdigest(),'bytes':os.path.getsize(args.base)}
        if base_id!=layout['base']:raise SystemExit(f'base GGUF identity {base_id} differs from the layout {layout["base"]}')
        pending=f'{args.out}.partial'
        if write_gguf_basis(layout,args.base,pending)!=layout['basis']['sha256']:
            os.unlink(pending);raise SystemExit('built basis differs from the layout identity')
        os.replace(pending,args.out);print(json.dumps({'basis':layout['basis']}),flush=True)


if __name__=='__main__':main()
