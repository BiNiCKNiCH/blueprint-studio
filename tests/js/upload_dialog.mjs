import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';

const fakes = {
  './state.js': 'export const state = {}; export const elements = globalThis.elements;',
  './constants.js': 'export const THEME_PRESETS={}, ACCENT_COLORS={}, SYNTAX_THEMES={};',
  './utils.js': 'export const lightenColor=()=>{};',
  './translations.js': 'export const t=x=>x;',
  './event-bus.js': 'export const eventBus={};',
  './minimap.js': 'export const applyMinimapState=()=>{};',
  './dialog-manager.js': 'export const openDialog=()=>{}; export const closeDialog=()=>{};',
  './workspace-layout.js': 'export const constrainSidebarWidth=()=>{};',
  './feedback-service.js': 'export const hideGlobalPending=()=>{}, notify=()=>{}, setControlPending=()=>{}, showGlobalPending=()=>{};',
};
const result = await esbuild.build({entryPoints:['custom_components/blueprint_studio/www/modules/ui.js'], bundle:true, write:false, format:'esm', platform:'node', plugins:[{name:'fakes',setup(build){
  build.onResolve({filter:/^\.\//}, a=>fakes[a.path] ? {path:a.path,namespace:'fake'} : undefined);
  build.onLoad({filter:/.*/,namespace:'fake'}, a=>({contents:fakes[a.path],loader:'js'}));
}}]});
const nodes = new Map();
function element(id='') { return {id, style:{}, classList:{remove(){}}, addEventListener(type, cb){this[type]=cb;}, remove(){nodes.delete(this.id);}, set textContent(v){this.text=v;}, get textContent(){return this.text;}}; }
const footer = element(); footer.insertBefore = button => nodes.set(button.id,button);
globalThis.elements = {modalOverlay:element(), modal:element(), modalTitle:element(), modalInput:element(), modalHint:element(), modalConfirm:element(), modalCancel:element()};
elements.modalConfirm.parentNode=footer;
globalThis.document = {getElementById:id=>nodes.get(id), querySelector:()=>footer, createElement:()=>element()};
globalThis.getComputedStyle = node=>node.style;
const ui = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
let decision = ui.showConfirmDialog({title:'Conflict',message:'Existing',extraText:'Overwrite all'});
assert.equal(nodes.get('modal-extra-choice').textContent,'Overwrite all');
nodes.get('modal-extra-choice').click();
assert.equal(await decision,'all');
decision = ui.showConfirmDialog({title:'Conflict',message:'Existing',extraText:'Overwrite all'});
ui.confirmModal();
assert.equal(await decision,true);
decision = ui.showConfirmDialog({title:'Conflict',message:'Existing',extraText:'Overwrite all'});
ui.hideModal();
assert.equal(await decision,null);
ui.showConfirmDialog({title:'Other',message:'Other'});
assert.equal(nodes.has('modal-extra-choice'),false);
ui.hideModal();
const controller = new AbortController();
const old = ui.showConfirmDialog({title:'Upload',message:'Existing',signal:controller.signal});
const other = ui.showConfirmDialog({title:'Other',message:'Existing'});
assert.equal(await old, null, 'replaced modal settles');
controller.abort();
assert.equal(elements.modalTitle.textContent, 'Other', 'old abort must not close another dialog');
ui.hideModal();
assert.equal(await other, null);
const active = new AbortController();
const waiting = ui.showConfirmDialog({title:'Upload',message:'Existing',signal:active.signal});
active.abort();
assert.equal(await waiting, null);
console.log('Real modal choices, abort ownership and cleanup passed');
