import {test} from 'node:test'
import assert from 'node:assert/strict'
import {interfaceMethods} from '../dist/index.js'
test('interface discovery resolves generic bases, overloads and explicit grants without implementations',()=>{
 const list=interfaceMethods(`interface Read<T>{
 /** Inspect current contents. */
 read():Promise<T>
 }
 interface Box extends Read<string>{
 size:number
 set(value:number):void
 set(value:string):void
 reset?:()=>boolean
 }`,'Box')
 assert.deepEqual(list([]),{})
 assert.match(list(['read']).read,/Inspect current contents.*\nread\(\): Promise<string>/)
 assert.deepEqual(Object.keys(list(['reset'])),['reset'])
 assert.equal(list(['set']).set.split('\n').length,2)
 assert.throws(()=>list(['size']),/Declare callable/)
 assert.throws(()=>list(['toString']),/Declare callable/)
 assert.throws(()=>interfaceMethods('interface Bad {','Bad'),/Fix the interface/)
 assert.throws(()=>interfaceMethods('','Absent'),/top-level/)
})
