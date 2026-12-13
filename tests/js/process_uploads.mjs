import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
const fake = {
 './polling.js': `export const baselineTreeSnapshotAfterUpload=async()=>{};`,
 './file-tree.js': `export const loadDirectory=async()=>{};`,
 './file-nav-helper.js': `export const revealAndOpenFile=async()=>{};`,
 './translations.js': `export const t=(k,v={})=>k+JSON.stringify(v);`,
 './drop-upload.js': `export const processFolderDrop=()=>{};`,
 './state.js': `export const state={lazyLoadingEnabled:true,currentNavigationPath:'',sftpConnections:[],activeSftp:{}}; export const elements={};`,
 './api.js': `export const fetchWithAuth=(url,o)=>globalThis.h.send(JSON.parse(o.body),o.signal); export const getAuthToken=async()=>null; export const downloadFileUrl=()=>{},downloadFolderUrl=()=>{},urlWithTicket=()=>{};`,
 './event-bus.js': `export const eventBus={emit:()=>[]};`,
 './constants.js': `export const API_BASE='/api',STREAM_BASE='/stream',UPLOAD_BASE='/upload';`,
 './ui.js': `export const showToast=(...args)=>globalThis.h.toasts.push(args); export const showConfirmDialog=(o)=>globalThis.h.dialog(o); export const showModal=()=>{throw Error('unexpected ZIP dialog')};`,
 './utils.js': `export const isTextFile=n=>n.endsWith('.txt');`,
 './zip-progress.js': `export const startUploadProgress=o=>globalThis.h.progress(o); export const createZipProgressId=()=>'',startZipProgress=()=>{};`,
 './feedback-service.js': `export const startOperationFeedback=()=>{};`,
 './sftp.js': `export const isSftpPath=p=>p?.startsWith('sftp://'); export const parseSftpPath=p=>({connId:'c',remotePath:p.slice(8)}); export const uploadSftpFile=(c,p,content,overwrite,b,signal,mtime)=>globalThis.h.send({path:p,overwrite,last_modified:mtime},signal); export const refreshSftp=async()=>{},connectToServer=()=>{},navigateSftp=()=>{},sftpStreamUrl=()=>{},sftpSelectedZipUrl=()=>{},getSftpConnectionDetails=()=>({host:'host',username:'u',auth:{}});`,
};
const built = await esbuild.build({entryPoints:['custom_components/blueprint_studio/www/modules/downloads-uploads.js'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'fake',setup(b){b.onResolve({filter:/^\.\//},a=>fake[a.path]?{path:a.path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:fake[a.path],loader:'js'}));}}]});
const {processUploads}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
globalThis.FileReader=class {readAsText(file){this.result=file.name;queueMicrotask(()=>this.onload());}};
globalThis.XMLHttpRequest=class {constructor(){this.upload={};} open(){} setRequestHeader(){} abort(){this.onabort();} send(fd){const request={path:fd.get('path'),overwrite:fd.get('overwrite')==='true',operation_id:fd.get('operation_id'),last_modified:Number(fd.get('last_modified'))}; h.send(request).then(result=>{this.status=result.status||200;this.responseText=JSON.stringify(result);this.onload();});}};
const files=()=>[new File(['a'],'a.txt',{lastModified:946684800123}),new File(['b'],'b.bin',{lastModified:946684800123}),new File(['c'],'c.txt',{lastModified:946684800123})];
function setup(choices=[]){
 const h=globalThis.h={calls:[],prompts:[],progresses:[],toasts:[], finishes:[], choices:[...choices], pending:[],
 async send(req,signal){if(signal?.aborted) throw new DOMException('cancel','AbortError'); this.calls.push(req); if (!req.path.startsWith('/')) assert.ok(req.operation_id, 'local upload requests carry operation ID'); return req.overwrite?{success:true}:{status:409};},
 dialog(o){this.prompts.push(o); if(!o.extraText)return Promise.resolve(true); const choice=this.choices.shift(); if(choice!=='wait') return Promise.resolve(choice); return new Promise(resolve=>{const done=v=>resolve(v);this.pending.push(done);o.signal?.addEventListener('abort',()=>done(null),{once:true});});},
 progress(o){this.progresses.push(o);return {update(){},finish(x){h.finishes.push(x)},fail(){},cancel(){}};}}; return h;
}
for(const target of ['dest','sftp://c/dest']){
 let h=setup([true,true,true]); await processUploads(files(),target); assert.equal(h.prompts.filter(x=>x.extraText).length,3); assert.equal(h.calls.filter(x=>x.overwrite).length,3); assert.ok(h.calls.every(x=>x.last_modified===946684800123));
 h=setup(['all']); await processUploads(files(),target); assert.equal(h.prompts.filter(x=>x.extraText).length,1); assert.equal(h.calls.filter(x=>x.overwrite).length,3);
 h=setup([null,true,true]); await processUploads(files(),target); assert.equal(h.calls.filter(x=>x.overwrite).length,2);
 h=setup(['wait']); const run=processUploads(files(),target); while(!h.pending.length) await new Promise(r=>setTimeout(r,0)); h.progresses[0].onCancel(); await run; assert.equal(h.calls.length,1);
 h=setup(['all',true,true,true]); await processUploads(files(),target); await processUploads(files(),target); assert.equal(h.prompts.filter(x=>x.extraText).length,4);
 h=setup(['wait',true,true,true]); const one=processUploads(files(),target), two=processUploads(files(),target); while(!h.pending.length || h.progresses.length<2) await new Promise(r=>setTimeout(r,0)); h.progresses[1].onCancel(); await Promise.race([two, new Promise((_,reject)=>setTimeout(()=>reject(Error('queued cancellation hung')),500))]); assert.equal(h.pending.length,1, 'other upload keeps its dialog'); h.pending[0]('all'); await one; assert.equal(h.prompts.filter(x=>x.extraText).length,1, 'aborted waiting dialog must not appear');
}
{
 const h=setup(); h.send=async req=>({success:true,metadata_warning:'unsupported'});
 await processUploads([new File(['a'],'a.txt',{lastModified:1})],'dest');
 assert.ok(h.toasts.some(x=>x[0].startsWith('toast.upload_mtime_warning')));
 assert.ok(!h.toasts.some(x=>x[0].startsWith('toast.upload_success')));
 assert.ok(h.finishes[0].startsWith('transfer.upload_mtime_warning'));
}
console.log('processUploads text/binary, local/SFTP, choices, cancellation and isolation passed');
