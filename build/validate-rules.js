#!/usr/bin/env node
// Dev-only sanity checker for rules/*.json — never run at extension runtime.
// Confirms each static ruleset is well-formed and that rule ids are unique within their file,
// and warns (does not fail) if rule counts start approaching Chrome's DNR platform limits.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RULES_DIR = path.join(__dirname, '..', 'rules');
const STATIC_RULESET_FILES = ['ads.json', 'trackers.json', 'popups.json'];

// Chrome's documented guaranteed-minimum static rule count per extension. The actual shared
// global pool can be higher, but staying well under this is a safe target for a curated list.
const GUARANTEED_MINIMUM_STATIC_RULES = 30000;
const WARN_THRESHOLD = GUARANTEED_MINIMUM_STATIC_RULES * 0.5;

let hasErrors = false;

function fail(message) {
  console.error(`ERROR: ${message}`);
  hasErrors = true;
}

function warn(message) {
  console.warn(`WARN: ${message}`);
}

function validateStaticRuleset(fileName) {
  const filePath = path.join(RULES_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    fail(`${fileName}: file not found`);
    return;
  }

  let rules;
  try {
    rules = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    fail(`${fileName}: invalid JSON — ${err.message}`);
    return;
  }

  if (!Array.isArray(rules)) {
    fail(`${fileName}: top-level value must be an array of DNR rules`);
    return;
  }

  const seenIds = new Set();
  let totalDomains = 0;

  rules.forEach((rule, index) => {
    if (typeof rule.id !== 'number' || !Number.isInteger(rule.id) || rule.id <= 0) {
      fail(`${fileName}[${index}]: "id" must be a positive integer`);
    } else if (seenIds.has(rule.id)) {
      fail(`${fileName}[${index}]: duplicate rule id ${rule.id}`);
    } else {
      seenIds.add(rule.id);
    }

    if (!rule.action || typeof rule.action.type !== 'string') {
      fail(`${fileName}[${index}] (id ${rule.id}): missing action.type`);
    }

    if (!rule.condition || typeof rule.condition !== 'object') {
      fail(`${fileName}[${index}] (id ${rule.id}): missing condition`);
    } else {
      const domains = rule.condition.requestDomains;
      if (domains) {
        if (!Array.isArray(domains)) {
          fail(`${fileName}[${index}] (id ${rule.id}): condition.requestDomains must be an array`);
        } else {
          totalDomains += domains.length;
          for (const domain of domains) {
            if (typeof domain !== 'string' || domain.includes('/') || domain.includes('*')) {
              fail(`${fileName}[${index}] (id ${rule.id}): "${domain}" is not a plain domain`);
            }
          }
        }
      }
    }
  });

  console.log(`${fileName}: ${rules.length} rule(s), ${totalDomains} domain entries`);
  if (rules.length > WARN_THRESHOLD) {
    warn(`${fileName} has ${rules.length} rules — approaching the guaranteed static rule budget`);
  }
}

function validateCosmeticSelectors() {
  const filePath = path.join(RULES_DIR, 'cosmetic-selectors.json');
  if (!fs.existsSync(filePath)) {
    fail('cosmetic-selectors.json: file not found');
    return;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    fail(`cosmetic-selectors.json: invalid JSON — ${err.message}`);
    return;
  }
  if (!Array.isArray(data.selectors)) {
    fail('cosmetic-selectors.json: "selectors" must be an array');
    return;
  }
  for (const [index, entry] of data.selectors.entries()) {
    if (typeof entry.selector !== 'string' || entry.selector.trim().length === 0) {
      fail(`cosmetic-selectors.json[${index}]: missing "selector" string`);
    }
    if (/[{}<>]/.test(entry.selector || '')) {
      fail(`cosmetic-selectors.json[${index}]: selector contains suspicious characters — not a plain CSS selector`);
    }
  }
  console.log(`cosmetic-selectors.json: ${data.selectors.length} selector(s)`);
}

// Check that the shipped JS guards and stylesheet match their build inputs.
function validateGeneratedFilterLists() {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'generate-filter-lists.js'), '--check'], {
    encoding: 'utf8',
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (result.status !== 0) {
    fail(output || 'Generated content filters are out of sync');
    return;
  }
  console.log(output);
}

for (const fileName of STATIC_RULESET_FILES) validateStaticRuleset(fileName);
validateCosmeticSelectors();
validateGeneratedFilterLists();

if (hasErrors) {
  console.error('\nValidation failed.');
  process.exit(1);
} else {
  console.log('\nAll rule files look valid.');
}
