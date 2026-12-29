const provider=require('./jvm.cjs').createJvmAnalysisProvider({...process.env,REA_VINEFLOWER_COMMAND:process.cwd()+'/vineflower'})
;(async()=>{for(const operation of ['inspect_jvm_decompiler','decompile_jvm_artifact']){
let r=await provider.execute({operation,input:operation.startsWith('inspect')?{}:{path:process.cwd()+'/frames.jar',output_directory:process.cwd()+'/output',classpath:[]}})
require('fs').writeFileSync(operation+'.json',JSON.stringify(r,null,2));console.log(JSON.stringify(r).slice(0,320),r.error?.message)
}await provider.close()})()
