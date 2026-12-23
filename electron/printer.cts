// Direct receipt printing for the Windows app (src/printer.ts): ESC/POS bytes sent raw to a printer, no print dialog.
//   windows: a printer Windows knows (USB, or Bluetooth paired as a COM port), through the spooler in RAW mode
//   serial:  a printer on a COM port (RS-232, a USB-to-serial cable, or Bluetooth serial), through Windows' own SerialPort
//   network: a network thermal printer on its raw port (9100), over TCP
// The page only hands over bytes and the printer's name or address; nothing it sends is run as a command.
const net = require('net') as typeof import('net');
const fs = require('fs') as typeof import('fs');
const os = require('os') as typeof import('os');
const path = require('path') as typeof import('path');
const { execFile } = require('child_process') as typeof import('child_process');

const MAX = 512 * 1024; // a receipt is a few KB

// RAW printing through winspool.drv. The printer's name and the file come in environment variables, never in the script.
const RAW_PS = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class RxposRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool OpenPrinter(string name, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool WritePrinter(IntPtr h, byte[] b, int n, out int written);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Printer not found: " + printer);
    try {
      DOCINFO di = new DOCINFO(); di.pDocName = "RxPOS receipt"; di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) throw new Exception("The printer would not start the receipt");
      StartPagePrinter(h);
      int written;
      bool ok = WritePrinter(h, data, data.Length, out written);
      EndPagePrinter(h); EndDocPrinter(h);
      if (!ok || written != data.Length) throw new Exception("The printer did not take the whole receipt");
    } finally { ClosePrinter(h); }
  }
}
"@
[RxposRaw]::Send($env:RXPOS_PRINTER, [IO.File]::ReadAllBytes($env:RXPOS_FILE))
`;

function sendWindows(name: string, bytes: Buffer): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const file = path.join(os.tmpdir(), `rxpos-receipt-${process.pid}-${Date.now()}.bin`);
    fs.writeFileSync(file, bytes);
    const done = (err: Error | null) => { fs.rm(file, { force: true }, () => {}); err ? reject(err) : resolve(); };
    const env = { ...process.env, RXPOS_PRINTER: name, RXPOS_FILE: file };
    if (process.platform === 'win32') {
      const encoded = Buffer.from(RAW_PS, 'utf16le').toString('base64');
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { env, windowsHide: true, timeout: 20000 }, (e, _out, errText) => {
        done(e ? new Error((String(errText).match(/Exception[^:]*: "?([^"\r\n]+)/) || [])[1] || 'The printer did not answer') : null);
      });
    } else {
      // macOS / Linux (development): CUPS in raw mode
      execFile('lp', ['-d', name, '-o', 'raw', file], { env, timeout: 20000 }, (e) => done(e ? new Error('The printer did not answer') : null));
    }
  });
}

// A COM port. Everything comes in environment variables, never in the script.
const SERIAL_PS = `
$ErrorActionPreference = 'Stop'
$p = New-Object System.IO.Ports.SerialPort $env:RXPOS_PORT, ([int]$env:RXPOS_BAUD), 'None', 8, 'One'
$p.WriteTimeout = 15000; $p.DtrEnable = $true; $p.RtsEnable = $true
if ($env:RXPOS_FLOW -eq 'xonxoff') { $p.Handshake = 'XOnXOff' }
$p.Open()
try { $b = [IO.File]::ReadAllBytes($env:RXPOS_FILE); $p.Write($b, 0, $b.Length); while ($p.BytesToWrite -gt 0) { Start-Sleep -Milliseconds 50 }; Start-Sleep -Milliseconds 200 } finally { $p.Close() }
`;
const powershell = (script: string, env: NodeJS.ProcessEnv, done: (e: Error | null, out: string) => void) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
  { env, windowsHide: true, timeout: 30000 }, (e, out) => done(e, String(out)));

const BAUDS = [9600, 19200, 38400, 57600, 115200];
/** A COM port's name and speed, or why not */
function serialJob(job: PrintJob) {
  const port = String(job?.port ?? '').toUpperCase(), baud = Number(job?.baud) || 9600;
  if (!/^COM\d{1,3}$/.test(port)) throw new Error('Choose the printer\'s COM port');
  if (!BAUDS.includes(baud)) throw new Error('Choose the printer\'s speed');
  return { port, baud, flow: job?.flow === 'xonxoff' ? 'xonxoff' : '' };
}
function sendSerial({ port, baud, flow }: { port: string; baud: number; flow: string }, bytes: Buffer): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('A COM port printer needs Windows'));
    const file = path.join(os.tmpdir(), `rxpos-receipt-${process.pid}-${Date.now()}.bin`);
    fs.writeFileSync(file, bytes);
    powershell(SERIAL_PS, { ...process.env, RXPOS_PORT: port, RXPOS_BAUD: String(baud), RXPOS_FLOW: flow, RXPOS_FILE: file }, (e) => {
      fs.rm(file, { force: true }, () => {});
      if (e) reject(new Error(`The printer on ${port} did not take the receipt: check the cable, the port and the speed, and that no other program uses it`)); else resolve();
    });
  });
}
const listSerial = () => new Promise<{ id: string; name: string }[]>((resolve) => {
  if (process.platform !== 'win32') return resolve([]);
  powershell('[System.IO.Ports.SerialPort]::GetPortNames()', process.env, (e, out) => resolve(e ? [] : [...new Set(out.split(/\s+/).filter((x) => /^COM\d{1,3}$/.test(x)))].map((x) => ({ id: x, name: x }))));
});

function sendNetwork(host: string, port: unknown, bytes: Buffer): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const sock = net.createConnection({ host, port: Number(port) || 9100 });
    let settled = false;
    const end = (err?: Error) => { if (settled) return; settled = true; sock.destroy(); err ? reject(err) : resolve(); };
    sock.setTimeout(6000, () => end(new Error(`No answer from the printer at ${host}`)));
    sock.on('error', (e: NodeJS.ErrnoException) => end(new Error(e.code === 'ECONNREFUSED' ? `The printer at ${host} refused the connection: check the port` : `Can't reach the printer at ${host}`)));
    sock.on('connect', () => sock.end(bytes, () => setTimeout(() => end(), 200)));
  });
}

const validHost = (h: unknown): h is string => typeof h === 'string' && /^[A-Za-z0-9.-]{1,253}$/.test(h);

/** The ipcMain handlers: rxpos:printers lists Windows printers, rxpos:print-raw prints */
/** What the page sends to print (src/printer.ts): ESC/POS bytes in base64, and where to send them */
type PrintJob = { data?: string; mode?: string; host?: unknown; port?: unknown; name?: unknown; baud?: unknown; flow?: unknown };

function register(ipcMain: typeof import('electron').ipcMain, getWin: () => InstanceType<typeof import('electron').BrowserWindow> | null) {
  ipcMain.handle('rxpos:printers', async (_e, kind?: string) => {
    if (kind === 'serial') return listSerial();
    const list = (await getWin()?.webContents.getPrintersAsync().catch(() => [])) || [];
    return list.map((p: any) => ({ id: p.name, name: p.displayName || p.name, isDefault: !!p.isDefault }));
  });
  ipcMain.handle('rxpos:print-raw', async (_e, job: PrintJob) => {
    try {
      const bytes = Buffer.from(String(job?.data || ''), 'base64');
      if (!bytes.length || bytes.length > MAX) throw new Error('Nothing to print');
      if (job.mode === 'network') {
        if (!validHost(job.host)) throw new Error('The printer\'s address is not valid');
        await sendNetwork(job.host, job.port, bytes);
      } else if (job.mode === 'windows') {
        if (typeof job.name !== 'string' || !job.name || job.name.length > 256) throw new Error('Choose a printer');
        await sendWindows(job.name, bytes);
      } else if (job.mode === 'serial') await sendSerial(serialJob(job), bytes);
      else throw new Error('This app prints to a Windows, COM port or network printer');
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  });
}

module.exports = { register, sendNetwork, serialJob };
