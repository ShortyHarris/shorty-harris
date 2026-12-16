// Builds the Code-node sources that carry client-style.js into n8n.
// Usage: node n8n/code/build-client-style-nodes.js [outDir]
// Writes one .js file per node; paste each into the node of the same name
// (WF2: "Client Style", "Client Style Check"; WF19/WF5: "Client Style", "Client Style Check").
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, 'client-style.js'), 'utf8')
  .replace(/\nif \(typeof module !== 'undefined'\) \{[\s\S]*?\n\}\n?$/, '\n');

// Top-level blocks of client-style.js by name (functions and the LENGTHS table), with
// comments dropped, so each node carries only what it calls.
const blocks = {};
src.replace(/^(?:function (\w+)|const (\w+) =)[\s\S]*?^\}\;?$/gm, function (m, f, c) { blocks[f || c] = m; return m; });
function pick(names) {
  const want = new Set(names);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of Array.from(want)) {
      for (const k of Object.keys(blocks)) {
        if (!want.has(k) && new RegExp('\\b' + k + '\\b').test(blocks[n])) { want.add(k); grew = true; }
      }
    }
  }
  return Object.keys(blocks).filter(function (k) { return want.has(k); }).map(function (k) { return blocks[k]; }).join('\n');
}
const uses = {
  'wf2-client-style': ['buildFirstEmailPrompt', 'firstEmailStyleAppendix'],
  'wf2-client-style-check': ['styleProblems'],
  'followup-client-style': ['followUpStyle', 'saysNoLinks'],
  'followup-client-style-check': ['styleProblems', 'followUpSubject']
};

function getStyle(ref) {
  return "let style = null;\ntry { const s = $('Get Email Style')." + ref + ".json; if (s && s.id) style = s; } catch (e) {}\n";
}

const tails = {
  // WF2, mode: Run Once for All Items. Input: Get Email Style.
  'wf2-client-style': getStyle('first()') + `
const items = $('Build Personalization Brief').all();
if (!style) return items.map(function (i) { return { json: i.json, pairedItem: { item: 0 } }; });
const c = $('Get Client').first().json || {};
const p = $('Get Prospect').first().json || {};
let language = 'English';
try { language = $('Get Campaign').first().json.language || 'English'; } catch (e) {}
const base = items[0].json;
const prompt = language === 'English'
  ? buildFirstEmailPrompt({ style: style, client: c, prospect: p, observation: base._observation || '' })
  : base.prompt + '\\n' + firstEmailStyleAppendix(style, c);
return [{ json: Object.assign({}, base, { prompt: prompt, _style_version_id: style.id }), pairedItem: { item: 0 } }];
`,
  // WF2, mode: Run Once for Each Item. Input: Localize Copy.
  'wf2-client-style-check': getStyle('first()') + `
const j = $input.item.json;
if (!style) return { json: j };
const out = Object.assign({}, j, { _style_version_id: style.id });
if (j._language !== 'English') return { json: out };
const c = $('Get Client').first().json || {};
const r = styleProblems(j.body, 'initial', style, c);
out._truncated = j._truncated || r.hard.length > 0;
out._style_problems = r.hard.concat(r.soft);
return { json: out };
`,
  // WF19 / WF5, mode: Run Once for Each Item. Input: Get Email Style.
  'followup-client-style': getStyle('item') + `
let client = {};
for (const n of ['Get Client Info', 'Get Sequence Client']) { try { const x = $(n).item.json; if (x && x.id) { client = x; break; } } catch (e) {} }
return { json: {
  style_block: style ? '\\n\\n' + followUpStyle(style, client) : '',
  allow_link: !style || !saysNoLinks(style),
  _style_version_id: style ? style.id : null
} };
`,
  // WF19 / WF5, mode: Run Once for Each Item. Input: Localize Copy.
  'followup-client-style-check': getStyle('item') + `
const j = $input.item.json;
if (!style) return { json: j };
let client = {};
for (const n of ['Get Client Info', 'Get Sequence Client']) { try { const x = $(n).item.json; if (x && x.id) { client = x; break; } } catch (e) {} }
const out = Object.assign({}, j, { _style_version_id: style.id });
if (j._language !== 'English') return { json: out };
const r = styleProblems(j.body, j.message_type || 'followup', style, client);
const sub = followUpSubject(style, String(j.subject || '').replace(/^Following up - /, '').trim());
if (sub) out.subject = sub;
out._truncated = j._truncated || r.hard.length > 0;
out._style_problems = r.hard.concat(r.soft);
return { json: out };
`
};

const outArg = process.argv.slice(2).find(function (a) { return a !== '--edge'; });
const outDir = outArg || path.join(__dirname, '..', '..', 'build', 'n8n-nodes');
if (require.main === module) fs.mkdirSync(outDir, { recursive: true });
if (require.main === module) for (const k of Object.keys(tails)) {
  const header = '// GENERATED from n8n/code/client-style.js by n8n/code/build-client-style-nodes.js. Edit there, not here.\n';
  fs.writeFileSync(path.join(outDir, k + '.js'), header + pick(uses[k]) + '\n\n' + tails[k].trim() + '\n');
}
if (require.main === module) console.log('wrote', Object.keys(tails).length, 'files to', outDir);

// The same functions as an ES module for the wizard-ai edge function, which writes the
// sample emails on the Email style page with exactly the prompts n8n uses. Regenerate it with
// `node n8n/code/build-client-style-nodes.js --edge`; a test fails if it is out of date.
function edgeModule() {
  const names = Object.keys(blocks).filter(function (k) { return k !== 'LENGTHS'; });
  return '// GENERATED from n8n/code/client-style.js by n8n/code/build-client-style-nodes.js --edge. Edit there, not here.\n'
    + '// deno-lint-ignore-file\n'
    + Object.keys(blocks).map(function (k) { return blocks[k]; }).join('\n')
    + '\n\nexport { ' + names.join(', ') + ' };\n';
}
module.exports = { edgeModule };
if (process.argv.includes('--edge')) {
  const target = path.join(__dirname, '..', '..', 'supabase', 'functions', '_shared', 'clientStyle.generated.js');
  fs.writeFileSync(target, edgeModule());
  console.log('wrote', target);
}
