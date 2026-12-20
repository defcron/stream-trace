const $ = id => document.getElementById(id);
const example = 'id: 1\nevent: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"text":"Hello 🌍"}}\n\n' +
  ': heartbeat\n\ndata: {"jsonrpc":"2.0","id":7,"result":{"text":"next"}}\n\n' +
  'data: {"unfinished":true}';
let lastReport = null;

// Parse lines incrementally, including CRLF split between chunks.
export function inspectStream(source, chunkSize) {
  const bytes = new TextEncoder().encode(source);
  const decoder = new TextDecoder();
  const events = [], findings = [];
  let line = '', skipLF = false, data = [], type = '', id = '', comments = 0;
  let blocks = 0, chunks = 0, invalidJson = 0;
  function finishLine() {
    if (line === '') {
      blocks++;
      if (data.length) {
        const body = data.join('\n');
        let json = 'text';
        if (body === '[DONE]') json = 'done';
        else {
          try { JSON.parse(body); json = 'valid'; }
          catch {
            if (/^[\s]*[\[{]/.test(body)) {
              json = 'invalid';
              invalidJson++;
              findings.push('Event ' + (events.length + 1) + ' looks like JSON but cannot be parsed.');
            }
          }
        }
        events.push({type: type || 'message', id, data: body, json});
      }
      data = [];
      type = '';
    } else if (line[0] === ':') {
      comments++;
    } else {
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'event') type = value;
      else if (field === 'id' && !value.includes('\0')) id = value;
      else if (field === 'retry' && !/^\d+$/.test(value)) findings.push('Ignored an invalid retry field.');
    }
    line = '';
  }
  function feed(text) {
    for (const char of text) {
      if (skipLF) {
        skipLF = false;
        if (char === '\n') continue;
      }
      if (char === '\r') { finishLine(); skipLF = true; }
      else if (char === '\n') finishLine();
      else line += char;
    }
  }
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks++;
    feed(decoder.decode(bytes.subarray(i, i + chunkSize), {stream: true}));
  }
  feed(decoder.decode());
  if (line || data.length || type) findings.push('The stream ended before a blank line. Pending data was not dispatched.');
  return {bytes: bytes.length, chunks, blocks, comments, invalidJson, events, findings};
}

function render() {
  const size = Number($('size').value);
  if (!Number.isInteger(size) || size < 1 || size > 65536) {
    $('stats').textContent = 'Enter a chunk size from 1 to 65536.';
    return;
  }
  const source = $('source').value;
  if (source.length > 2000000) {
    $('stats').textContent = 'Please use an input under two million characters.';
    return;
  }
  const report = inspectStream(source, size);
  lastReport = report;
  $('stats').textContent = report.bytes + ' bytes · ' + report.chunks + ' chunks · ' +
    report.events.length + ' events · ' + report.comments + ' comments';
  $('findings').replaceChildren();
  for (const finding of report.findings) {
    const row = document.createElement('div');
    row.className = 'finding';
    row.textContent = finding;
    $('findings').append(row);
  }
  if (!report.findings.length) $('findings').textContent = 'No issues detected by these checks.';
  $('events').replaceChildren();
  for (const [index, event] of report.events.slice(0, 200).entries()) {
    const card = document.createElement('div');
    card.className = 'event';
    const title = document.createElement('strong');
    title.textContent = '#' + (index + 1) + ' · ' + event.type + ' · ' + event.json;
    const body = document.createElement('pre');
    body.textContent = event.data;
    card.append(title, body);
    $('events').append(card);
  }
  if (report.events.length > 200) $('events').append('Showing the first 200 events.');
  $('export').disabled = false;
}
$('sample').addEventListener('click', () => { $('source').value = example; render(); });
$('run').addEventListener('click', render);
$('export').addEventListener('click', () => {
  if (!lastReport) return;
  // Exclude event payloads and IDs from the exported summary.
  const {events, ...summary} = lastReport;
  const blob = new Blob([JSON.stringify({...summary, events: events.map(e => ({type: e.type, json: e.json, characters: e.data.length}))}, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'stream-trace-summary.json';
  link.click();
  URL.revokeObjectURL(url);
});
