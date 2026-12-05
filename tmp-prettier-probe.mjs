import * as prettier from 'prettier'
const samples = { json: '{"a":1}', jsonc: '{"a":1,}', css: '.a{color:red}', scss: '.a{color:red}', less: '.a{color:red}', html: '<div></div>' }
for (const [parser, source] of Object.entries(samples)) {
  try { const out = await prettier.format(source, { parser }); console.log(parser, 'ok', JSON.stringify(out)) }
  catch (error) { console.log(parser, 'fail', String(error).split('\n')[0].slice(0, 90)) }
}