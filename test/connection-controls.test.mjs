import assert from 'node:assert/strict';
import test from 'node:test';
import { changeCookieRules } from '../src/options/connection-controls.mjs';

test('Chromium cookie blocking sets and clears only this extension’s regular profile rules', async () => {
  const calls = [];
  const api = {
    runtime: {getManifest: () => ({optional_permissions: ['contentSettings']})},
    permissions: {request: async () => true, contains: async () => true},
    contentSettings: {cookies: {set: async rule => calls.push(rule), clear: async rule => calls.push(rule)}}
  };
  await changeCookieRules(api, true);
  await changeCookieRules(api, false);
  assert.deepEqual(calls, [{primaryPattern: '<all_urls>', setting: 'block', scope: 'regular'}, {scope: 'regular'}]);
});

test('Firefox respects a managed cookie policy and a denied permission', async () => {
  const api = {
    runtime: {getManifest: () => ({optional_permissions: ['privacy']})},
    permissions: {request: async () => true, contains: async () => true},
    privacy: {websites: {cookieConfig: {get: async () => ({levelOfControl: 'not_controllable'})}}}
  };
  assert.match(await changeCookieRules(api, true), /managed/);
  api.permissions.request = async () => false;
  assert.match(await changeCookieRules(api, true), /declined/);
});
