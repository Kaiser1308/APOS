import fs from 'node:fs';
const path = 'src/cli/maintenance.test.ts';
let text = fs.readFileSync(path, 'utf8');
function replace(from, to) {
  if (text.split(from).length !== 2) throw new Error('Expected exactly one instrumentation target');
  text = text.replace(from, to);
}
replace(
  '  removeTemp();',
  `  const start = performance.now();\n  removeTemp();\n  console.log('APOS_DIAGNOSTIC', JSON.stringify({ test: expect.getState().currentTestName, phase: 'cleanup', ms: performance.now() - start }));`,
);
replace(
  '    const p = await maintProject(options);',
  `    const start = performance.now();\n    const p = await maintProject(options);`,
);
replace(
  '    return p;\n  };\n  const submit',
  `    console.log('APOS_DIAGNOSTIC', JSON.stringify({ test: expect.getState().currentTestName, phase: 'prepare', ms: performance.now() - start }));\n    return p;\n  };\n  const submit`,
);
replace(
  "    await p.invoke('package', 'submit', 'GOAL-MAINT-001', 'WP-MAIN', '--commit', sha);",
  `    const start = performance.now();\n    await p.invoke('package', 'submit', 'GOAL-MAINT-001', 'WP-MAIN', '--commit', sha);\n    console.log('APOS_DIAGNOSTIC', JSON.stringify({ test: expect.getState().currentTestName, phase: 'submit', ms: performance.now() - start }));`,
);
fs.writeFileSync(path, text);
