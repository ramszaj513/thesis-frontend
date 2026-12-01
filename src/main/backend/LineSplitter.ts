import { StringDecoder } from 'node:string_decoder';

export class LineSplitter {
  private readonly decoder = new StringDecoder('utf8');
  private buffer = '';
  private scanned = 0;

  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: Buffer | string): void {
    this.buffer += typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    let start = 0;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n', Math.max(start, this.scanned))) !== -1) {
      this.emit(this.buffer.slice(start, newline));
      start = newline + 1;
      this.scanned = 0;
    }
    this.buffer = this.buffer.slice(start);
    this.scanned = this.buffer.length;
  }

  end(): void {
    const rest = this.buffer + this.decoder.end();
    this.buffer = '';
    this.scanned = 0;
    this.emit(rest);
  }

  private emit(line: string): void {
    const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (trimmed.length > 0) this.onLine(trimmed);
  }
}
