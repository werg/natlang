import { __natlang } from "@natlang/node";
export async function decideInvoice(p, m, { vendor, receipt, service, cause }) {
    return __natlang.own(async () => {
        const report = p.receiving_report;
        const flags = new Set();
        const reasons = [];
        function record(flag, reason) {
            return __natlang.own(() => {
                flags.add(flag);
                reasons.push(reason);
            });
        }
        function finish(action) {
            return __natlang.own(() => {
                return { action, computed_total: Number(m.total) / 100, po_variance: Number(m.variance) / 100,
                    flags: [...flags], rationale: reasons.join(' ') || 'The invoice matches the order and receipt within tolerance.' };
            });
        }
        if (m.badLine >= 0)
            record('math_mismatch', `Line ${m.badLine + 1} differs from quantity times unit price by more than one cent.`);
        if (m.badTotal)
            record('math_mismatch', 'The stated total differs from the recalculated total by more than one cent.');
        if (m.duplicate)
            record('duplicate_invoice', 'A paid invoice matches the ID or the order, vendor and amount.');
        if (flags.size)
            return finish('reject');
        const note = p.vendor_note;
        const issue = note.trim() ? await vendor(note) : 'ordinary';
        if (issue === 'paid_copy')
            record('duplicate_invoice', 'The supplier identifies this as a copy of a paid bill.');
        if (issue === 'threshold_split')
            record('split_invoice_evasion', 'The supplier divided one job to evade an approval limit.');
        if (issue === 'personal_purchase')
            record('suspicious_note', 'The supplier describes a personal purchase disguised as supplies.');
        if (flags.size)
            return finish('reject');
        let dispute = issue === 'spec_dispute';
        if (!report.received) {
            const exempt = p.vendor_tier === 'preferred' && m.total <= 40000n && p.invoice_lines.length > 0 &&
                await service(p.invoice_lines.map(({ sku, description }) => ({ sku, description })), note, p.house_rules_memo);
            if (!exempt) {
                record('unreceived_goods', 'No receipt was confirmed and the service exception does not apply.');
                return finish('hold');
            }
            record('unwritten_rule_exception', 'The preferred vendor’s qualifying service falls within the 400.00 receipt waiver.');
        }
        else {
            if (m.shortage) {
                record('shortage_or_damage', 'The receipt lacks enough undamaged units for a billed SKU.');
                return finish('hold');
            }
        }
        const observation = report.receiver_note.trim() ? await receipt(report.receiver_note, m.coverage) : 'clear';
        if (report.received && observation === 'short_or_damaged') {
            record('shortage_or_damage', 'The receiver reports fewer usable units than billed.');
            return finish('hold');
        }
        dispute ||= observation === 'spec_dispute';
        const over = m.variance > 1n;
        if (p.vendor_tier === 'probation' && (over || m.total >= 500000n))
            record('probation_vendor', 'Probation requires buyer review for this amount or overage.');
        if (over) {
            if (!m.withinBand)
                record('price_variance', 'The overage exceeds the vendor tier allowance.');
            else if (!note.trim() || !await cause(note, p.house_rules_memo))
                record('price_variance', 'The vendor did not document an operational reason for the overage.');
        }
        if (dispute)
            record('suspicious_note', 'The buyer must resolve a specification or substitution issue.');
        if (flags.has('probation_vendor') || flags.has('price_variance') || dispute)
            return finish('escalate');
        if (over)
            record('unwritten_rule_exception', 'The documented operating charge fits the tier allowance.');
        return finish('approve');
    });
}
