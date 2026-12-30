// Intercept the SDK's HTTP transport so the route test checks the actual provider payload.
import assert from 'node:assert/strict';

globalThis.fetch = async (url, init) => {
  const { generationConfig: config, contents, systemInstruction } = JSON.parse(init.body);
  const last = contents.at(-1).parts[0].text;
  if (JSON.stringify(systemInstruction).includes('Rewrite the project request')) {
    return Response.json({
      usageMetadata: { promptTokenCount: 12, totalTokenCount: 32 },
      candidates: [{ content: { role: 'model', parts: [{ text: 'Enhanced request' }] } }],
    });
  }
  if (last === 'Image plan') assert.equal(contents.at(-1).parts[1].inlineData.mimeType, 'image/png');
  const artifact =
    '<boltArtifact><boltAction type="file" filePath="App.tsx">source</boltAction></boltArtifact>';
  let text = artifact;
  if (last === 'Build this') {
    assert.match(JSON.stringify(systemInstruction), /boltArtifact/);
    assert.match(JSON.stringify(contents), /picture holder/);
    assert.equal(config.maxOutputTokens, undefined);
  } else {
    assert.doesNotMatch(
      JSON.stringify({ contents, systemInstruction }),
      /boltArtifact|package.json|secret-edit/,
    );
    assert.equal(config.responseMimeType, 'application/json');
    assert.equal(config.responseJsonSchema.maxItems, 6);
    assert.equal(config.maxOutputTokens, 768);
    assert.deepEqual(config.stopSequences, ['<boltArtifact', '<boltAction']);
    if (last !== 'Unexpected files') {
      text = JSON.stringify(['Designer portfolio', 'Filter "featured" work', 'Add a picture holder']);
      if (last === 'Fenced JSON') text = '```json\n' + text + '\n```';
      if (last === 'Empty plan') text = '';
    }
  }
  const result = (text) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] });
  if (String(url).includes('streamGenerateContent')) {
    const events = (text ? [...text] : ['']).map((char) => 'data: ' + JSON.stringify(result(char)) + '\n\n');
    return new Response(events.join(''), { headers: { 'Content-Type': 'text/event-stream' } });
  }
  return Response.json(result(text));
};
