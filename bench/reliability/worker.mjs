// IPC-only workers for the independent-process test. All inputs are synthetic.
import { DatabaseSync } from 'node:sqlite';
import { MemoryEngine } from '../../lib/memory/engine.js';

const [file,mode,index='0']=process.argv.slice(2);
const engine=new MemoryEngine(file);
const scope={role:'studio',subject:'author',speaker:'author',audience:['author']};
function write(id,at,key,value) {
  return engine.write({...scope,id,at,text:`My ${key} is ${value}.`,facts:[{key,value}]});
}

process.send({phase:'ready'});
process.once('message',()=>{
  try {
    if (mode==='crash' || mode==='crash-after') {
      // Stop precisely after the real engine's inserts and before SQLite's
      // COMMIT. The parent kills this process while the journal is active.
      const original=DatabaseSync.prototype.exec;
      DatabaseSync.prototype.exec=function(sql) {
        if(sql==='COMMIT') {
          if(mode==='crash-after') original.call(this,sql);
          process.send({phase:mode==='crash-after'?'after-commit':'before-commit'});
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);
        }
        return original.call(this,sql);
      };
      write('interrupted',20,'folio','juniper');
    } else if(mode==='concurrent') {
      const shared=write('exact-replay',10,'shared','tambour');
      let collision;
      try { collision=write('id-conflict',11,'choice','value-'+index).stored; }
      catch(error) {
        if (!error.message.includes('different payload')) throw error;
        collision=0;
      }
      let stored=0;
      for (let i=0;i<12;i++) stored+=write(`source-${index}-${i}`,30+i,`attr-${index}-${i}`,`v-${i}`).stored;
      process.send({phase:'done',shared,collision,stored});
    } else if(mode==='erase') {
      process.send({phase:'done',result:engine.forget({...scope,id:'erase',at:60,key:'shelf'})});
    } else if(mode==='late') {
      process.send({phase:'done',result:write('backlog',58,'scope/winter/shelf','saffron')});
    } else { throw new Error('Unknown test worker mode'); }
    engine.close();
    process.disconnect();
  } catch(error) {
    process.send({phase:'error',message:error.stack});
    process.exitCode=1;
    process.disconnect();
  }
});
