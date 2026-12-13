import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
const fake={
 'state.js':`export const state=globalThis.h.state={lazyLoadingEnabled:true,currentNavigationPath:'',currentFolderPath:'',openTabs:[],loadedDirectories:new Map(),expandedFolders:new Set(),navigationHistory:[],sftpConnections:[],activeSftp:{}}; export const elements={},gitState={},giteaState={};`,
 'event-bus.js':`export const eventBus={on:()=>{},emit:(...args)=>globalThis.h.emit(...args)};`,
 'constants.js':`export const API_BASE='/api',STREAM_BASE='/stream',UPLOAD_BASE='/upload';`,
 'translations.js':`export const t=k=>k;`,
 'ui.js':`export const showToast=()=>{},showConfirmDialog=async()=>true,showModal=()=>{};`,
 'settings.js':`export const saveSettings=async()=>{};`,
 'feedback-service.js':`export const getActiveOperationSummary=()=>[],startOperationFeedback=()=>({});`,
 'zip-progress.js':`export const startUploadProgress=o=>{globalThis.h.progress=o;return {update(){},finish(){},fail(){},cancel(){}}};export const createZipProgressId=()=>'',startZipProgress=()=>{};`,
 'sftp.js':`export const isSftpPath=()=>false,parseSftpPath=()=>({}),getSftpConnectionDetails=()=>null,refreshSftp=async()=>{},uploadSftpFile=()=>{},connectToServer=()=>{},navigateSftp=()=>{},sftpStreamUrl=()=>{},sftpSelectedZipUrl=()=>{};`,
 'utils.js':`export const isTextFile=()=>true;`,
 'drop-upload.js':`export const processFolderDrop=()=>{};`,
 'file-tree.js':`export const loadDirectory=async()=>{},renderFileTree=()=>{};`,
};
const build=await esbuild.build({stdin:{contents:`export {initWebSocketSubscription} from './custom_components/blueprint_studio/www/modules/api.js';export {processUploads} from './custom_components/blueprint_studio/www/modules/downloads-uploads.js';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',external:['/blueprint_studio/*'],plugins:[{name:'boundary',setup(b){b.onResolve({filter:/^\.\//},a=>fake[a.path.slice(2)]?{path:a.path.slice(2),namespace:'fake'}:a.kind==='dynamic-import'?{path:a.path,external:true}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:fake[a.path],loader:'js'}));}}]});
let receive; let requests=[]; let reloads=[]; let mode='normal';
const conn={addEventListener(){},async subscribeMessage(cb){receive=cb;return ()=>{};}};
globalThis.window={parent:{hassConnection:Promise.resolve({conn})},location:{origin:'http://localhost'}};
globalThis.document={visibilityState:'visible',hasFocus:()=>true};
globalThis.h={emit:(name)=>{if(name==='ui:reload-files')reloads.push(requests.length);return [];}};
globalThis.FileReader=class {readAsText(f){this.result=f.name;queueMicrotask(()=>this.onload());}};
globalThis.fetch=async (url,options)=>{
 const body=JSON.parse(options.body); requests.push(body);
 if (mode==='conflict' && requests.length===1)return Response.json({message:'exists'},{status:409});
 await receive({action:'upload',path:body.path,operation_id:body.operation_id});
 await receive({action:'external_change',path:body.path});
 if(mode==='cancel' && requests.length===1) h.progress.onCancel();
 return Response.json({success:true});
};
const {processUploads,initWebSocketSubscription}=await import(`data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString('base64')}`);
await initWebSocketSubscription();
for(mode of ['normal','conflict','cancel']) {
 requests=[];reloads=[];
 await processUploads([new File(['a'],'one.txt'),new File(['b'],'two.txt')],'dest');
 assert.ok(requests.every(x=>x.operation_id),'all JSON uploads need operation IDs');
 assert.deepEqual(reloads,[requests.length],`${mode}: no reload while processing; one final reconciliation`);
}
console.log('Real processUploads + API WebSocket event path passed');
