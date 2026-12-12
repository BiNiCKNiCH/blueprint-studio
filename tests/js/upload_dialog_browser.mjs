// Run: node tests/js/upload_dialog_browser.mjs (optional CHROMIUM_PATH=/path/to/chromium)
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { chromium } from 'playwright-core';
const fake = {
 './state.js': `export const state={}; export const elements=globalThis.elements;`,
 './constants.js': `export const THEME_PRESETS={},ACCENT_COLORS={},SYNTAX_THEMES={};`,
 './utils.js': `export const lightenColor=()=>{};`,
 './translations.js': `export const t=x=>x;`,
 './event-bus.js': `export const eventBus={};`,
 './minimap.js': `export const applyMinimapState=()=>{};`,
 './workspace-layout.js': `export const constrainSidebarWidth=()=>{};`,
 './feedback-service.js': `export const hideGlobalPending=()=>{},notify=()=>{},setControlPending=()=>{},showGlobalPending=()=>{};`,
};
const build=await esbuild.build({entryPoints:['custom_components/blueprint_studio/www/modules/ui.js'],bundle:true,write:false,format:'iife',globalName:'ui',platform:'browser',plugins:[{name:'boundary',setup(b){b.onResolve({filter:/^\.\//},a=>fake[a.path]?{path:a.path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},a=>({contents:fake[a.path],loader:'js'}));}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true});
try {
 const page=await browser.newPage();
 await page.setContent(`<button id="origin">Origin</button><div id="modal-overlay"><div id="modal" role="dialog"><h2 id="modal-title"></h2><div id="modal-body"><input id="modal-input"><div id="modal-hint"></div></div><div class="modal-footer"><button id="modal-cancel">Cancel</button><button id="modal-confirm">Confirm</button></div></div></div><style>#modal-overlay:not(.visible){display:none}</style>`);
 await page.evaluate(()=>{globalThis.elements={}; for(const name of ['modalOverlay','modal','modalTitle','modalInput','modalHint','modalConfirm','modalCancel']) elements[name]=document.getElementById(name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()));});
 await page.addScriptTag({content:build.outputFiles[0].text});
 await page.evaluate(()=>{document.querySelector('#modal-cancel').onclick=ui.hideModal;document.querySelector('#modal-confirm').onclick=ui.confirmModal;document.querySelector('#origin').focus();});
 const show=()=>page.evaluate(()=>{window.result='pending';ui.showConfirmDialog({title:'Conflict',message:'Existing',confirmText:'Overwrite',cancelText:'Cancel',extraText:'Overwrite all'}).then(v=>window.result=v);});
 await show(); await page.locator('#modal-extra-choice').click(); assert.equal(await page.evaluate(()=>window.result),'all');
 await show(); await page.keyboard.press('Escape'); assert.equal(await page.evaluate(()=>window.result),null);
 await show(); await page.locator('#modal-confirm').focus(); await page.keyboard.press('Enter'); assert.equal(await page.evaluate(()=>window.result),true);
 await show(); await page.locator('#modal-cancel').focus(); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(()=>document.activeElement.id),'modal-extra-choice'); await page.keyboard.press('Enter'); assert.equal(await page.evaluate(()=>window.result),'all');
 await page.evaluate(()=>{window.c=new AbortController();window.first='pending';window.second='pending';ui.showConfirmDialog({title:'Upload',message:'A',signal:c.signal}).then(v=>first=v);ui.showConfirmDialog({title:'Other',message:'B'}).then(v=>second=v);c.abort();});
 assert.equal(await page.evaluate(()=>window.first),null); assert.equal(await page.locator('#modal-title').textContent(),'Other'); assert.equal(await page.evaluate(()=>window.second),'pending'); await page.keyboard.press('Escape');
 console.log('Chromium real modal: all, Escape, keyboard, and abort ownership passed');
} finally { await browser.close(); }
