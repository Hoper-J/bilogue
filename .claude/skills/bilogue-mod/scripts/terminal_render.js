// Renders a terminal's output. stdin: {"data": base64} | {"snap": id}; stdout: {"reply": base64} | {"snap": id, lines, top, alt}
const { Terminal } = require('@xterm/headless')
const [cols, rows] = [Number(process.argv[2]), Number(process.argv[3])]
const term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true })
const out = value => process.stdout.write(JSON.stringify(value) + '\n')
term.onData(data => out({ reply: Buffer.from(data, 'binary').toString('base64') }))
let rest = ''
process.stdin.on('data', chunk => {
  rest += chunk
  let end
  while ((end = rest.indexOf('\n')) >= 0) {
    const message = JSON.parse(rest.slice(0, end))
    rest = rest.slice(end + 1)
    if (message.data !== undefined) term.write(Buffer.from(message.data, 'base64'))
    else term.write('', () => {
      const buffer = term.buffer.active
      const lines = []
      for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
      out({ snap: message.snap, lines, top: buffer.viewportY, alt: buffer.type === 'alternate' })
    })
  }
})
