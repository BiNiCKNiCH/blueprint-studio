import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
const fake = {
 './state.js': `export const state=globalThis.fixture.state;`,
 './api.js': `export const fetchWithAuth=async()=>globalThis.fixture.response;`,
 './constants.js': `export const API_BASE='/api';`,
 './ui.js': `export const showToast=(...args)=>globalThis.fixture.toasts.push(args);`,
 './event-bus.js': `export const eventBus={on:()=>{},emit:(...args)=>{globalThis.fixture.events.push(args);return []}};`,
 './translations.js': `export const t=(key)=>key;`,
 './upload-operation.js': `export const deferUnattributedTreeUpdate=()=>false;`,
};
const build=await esbuild.build({entryPoints:['custom_components/blueprint_studio/www/modules/polling.js'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'boundary',setup(b){b.onResolve({filter:/^\.\//},a=>fake[a.path]?{path:a.path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:fake[a.path],loader:'js'}));}}]});
globalThis.document={visibilityState:'visible',hasFocus:()=>true};
globalThis.fixture={state:{activeTab:{path:'file.txt',mtime:100,revision:'old',modified:true}},response:{success:true,mtime:100,revision:'new'},events:[],toasts:[]};
const {checkFileUpdates}=await import('data:text/javascript;base64,'+Buffer.from(build.outputFiles[0].text).toString('base64'));
await checkFileUpdates();
assert.equal(fixture.state.activeTab.externalConflict,true);
assert.ok(fixture.toasts.some(x=>x[0]==='toast.external_save_conflict'));
console.log('same-mtime editor conflict detected');
