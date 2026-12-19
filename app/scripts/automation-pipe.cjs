const { createInterface } = require('node:readline');
const koffi = require('koffi');

const kernel = koffi.load('kernel32.dll');
const security = koffi.load('advapi32.dll');
const CloseHandle = kernel.func('int CloseHandle(void *handle)');
const GetLastError = kernel.func('uint32_t GetLastError()');
const GetCurrentProcess = kernel.func('void *GetCurrentProcess()');
const LocalFree = kernel.func('void *LocalFree(void *memory)');
const OpenProcessToken = security.func('int OpenProcessToken(void *process, uint32_t access, _Out_ void **token)');
const GetTokenInformation = security.func('int GetTokenInformation(void *token, int kind, void *data, uint32_t size, _Out_ uint32_t *length)');
const ConvertSid = security.func('int ConvertSidToStringSidW(void *sid, _Out_ void **text)');
const ParseDescriptor = security.func('int ConvertStringSecurityDescriptorToSecurityDescriptorW(str16 text, uint32_t revision, _Out_ void **descriptor, void *size)');
const FormatDescriptor = security.func('int ConvertSecurityDescriptorToStringSecurityDescriptorW(void *descriptor, uint32_t revision, uint32_t info, _Out_ void **text, void *length)');
const SetFileSecurity = security.func('int SetFileSecurityW(str16 path, uint32_t info, void *descriptor)');
const GetNamedSecurityInfo = security.func('uint32_t GetNamedSecurityInfoW(str16 path, int kind, uint32_t info, void *owner, void *group, void *dacl, void *sacl, _Out_ void **descriptor)');
const GetSecurityInfo = security.func('uint32_t GetSecurityInfo(void *handle, int kind, uint32_t info, void *owner, void *group, void *dacl, void *sacl, _Out_ void **descriptor)');

const SecurityAttributes = koffi.struct('SecurityAttributes', {
  length: 'uint32_t', descriptor: 'void *', inherit: 'int',
});
const CreateNamedPipe = kernel.func('void *CreateNamedPipeW(str16 path, uint32_t access, uint32_t mode, uint32_t maxInstances, uint32_t outSize, uint32_t inSize, uint32_t timeout, SecurityAttributes *security)');
const ConnectNamedPipe = kernel.func('int ConnectNamedPipe(void *pipe, void *overlapped)');
const CreateFile = kernel.func('void *CreateFileW(str16 path, uint32_t access, uint32_t share, void *security, uint32_t disposition, uint32_t flags, void *templateFile)');
const ReadFile = kernel.func('int ReadFile(void *pipe, void *data, uint32_t size, _Out_ uint32_t *read, void *overlapped)');
const WriteFile = kernel.func('int WriteFile(void *pipe, const void *data, uint32_t size, _Out_ uint32_t *written, void *overlapped)');

const tokenQuery = 0x8;
const tokenUser = 1;
const daclInfo = 0x4;
const protectedDaclInfo = 0x80000000;
const firstPipeInstance = 0x00080000;
const duplex = 0x3;
const nowait = 0x1;
const rejectRemoteClients = 0x8;
const pipeConnected = 535;
const pipeListening = 536;
const noData = 232;
const readControl = 0x00020000;
const openExisting = 3;
const fileObject = 1;
const invalidHandle = (1n << BigInt(koffi.sizeof('void *') * 8)) - 1n;
const maxConnections = 32;
const maxBuffered = 1024 * 1024;

function check(ok, operation, code) {
  if (!ok) throw new Error(`${operation} failed (Win32 ${code ?? GetLastError()})`);
}

function allocatedText(text) {
  try { return koffi.decode.string16(text); }
  finally { LocalFree(text); }
}

function ownerDacl() {
  const token = [null];
  check(OpenProcessToken(GetCurrentProcess(), tokenQuery, token), 'OpenProcessToken');
  try {
    const size = [0];
    GetTokenInformation(token[0], tokenUser, null, 0, size);
    check(size[0] > 0, 'GetTokenInformation size');
    const user = Buffer.alloc(size[0]);
    check(GetTokenInformation(token[0], tokenUser, user, user.length, size), 'GetTokenInformation');
    const text = [null];
    check(ConvertSid(koffi.decode(user, 'void *'), text), 'ConvertSidToStringSid');
    return `D:P(A;;GA;;;${allocatedText(text[0])})`;
  } finally {
    CloseHandle(token[0]);
  }
}

function formatDacl(descriptor) {
  const text = [null];
  check(FormatDescriptor(descriptor, 1, daclInfo, text, null), 'ConvertSecurityDescriptorToStringSecurityDescriptor');
  return allocatedText(text[0]);
}

function audit(operation, target, expected) {
  const descriptor = [null];
  if (operation === 'audit-file') {
    const result = GetNamedSecurityInfo(target, fileObject, daclInfo, null, null, null, null, descriptor);
    check(result === 0, 'GetNamedSecurityInfo', result);
  } else {
    const handle = CreateFile(target, readControl, 0, null, openExisting, 0, null);
    check(koffi.address(handle) !== invalidHandle, 'Open pipe for audit');
    try {
      const result = GetSecurityInfo(handle, fileObject, daclInfo, null, null, null, null, descriptor);
      check(result === 0, 'GetSecurityInfo', result);
    } finally {
      CloseHandle(handle);
    }
  }
  try {
    // The object manager maps GA to the file object's concrete full-control mask.
    const actual = formatDacl(descriptor[0]).replace(';;FA;;;', ';;GA;;;');
    if (actual !== expected) throw new Error(`${operation} found an unexpected DACL: ${actual}`);
  } finally {
    LocalFree(descriptor[0]);
  }
}

function listen(path, descriptor) {
  const attributes = { length: koffi.sizeof(SecurityAttributes), descriptor, inherit: 0 };
  function create(first) {
    const handle = CreateNamedPipe(path, duplex | (first ? firstPipeInstance : 0), nowait | rejectRemoteClients,
      maxConnections + 1, 65536, 65536, 0, attributes);
    check(koffi.address(handle) !== invalidHandle, 'CreateNamedPipe');
    return handle;
  }

  const connections = new Map();
  const buffer = Buffer.alloc(16384);
  const count = [0];
  let nextId = 0;
  let listener = create(true);
  let timer;
  let stopped = false;
  const output = (line) => process.stdout.write(line + '\n');
  const input = createInterface({ input: process.stdin });

  function close(id, connection) {
    CloseHandle(connection.handle);
    connections.delete(id);
    output(`close ${id}`);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    CloseHandle(listener);
    for (const connection of connections.values()) CloseHandle(connection.handle);
    connections.clear();
    input.close();
    process.stdin.destroy();
    LocalFree(descriptor);
  }

  function accept() {
    const connected = ConnectNamedPipe(listener, null);
    const error = connected ? 0 : GetLastError();
    // In nonblocking mode a successful ConnectNamedPipe can mean that the
    // instance has just become available. Only ERROR_PIPE_CONNECTED proves a peer.
    if (connected || error === pipeListening) return;
    if (error === noData) {
      CloseHandle(listener);
      listener = create(false);
      return;
    }
    check(error === pipeConnected, 'ConnectNamedPipe', error);
    if (connections.size === maxConnections) {
      CloseHandle(listener);
    } else {
      const id = String(++nextId);
      connections.set(id, { handle: listener, queue: [], buffered: 0, closing: false });
      output(`open ${id}`);
    }
    listener = create(false);
  }

  function transfer(id, connection) {
    const { handle, queue } = connection;
    if (!connection.closing && process.stdout.writableLength < maxBuffered) {
      if (ReadFile(handle, buffer, buffer.length, count, null)) {
        if (count[0] > 0) output(`${id} ${buffer.toString('base64', 0, count[0])}`);
      } else if (GetLastError() !== noData) {
        close(id, connection);
        return;
      }
    }
    const frame = queue[0];
    if (frame) {
      const { bytes } = frame;
      // Bound each nonblocking write to fit the pipe quota even for a full protocol frame.
      if (!WriteFile(handle, bytes, Math.min(bytes.length, buffer.length), count, null)) {
        close(id, connection);
        return;
      }
      connection.buffered -= count[0];
      if (count[0] === bytes.length) {
        queue.shift();
        if (frame.ack) output(`drain ${id}`);
      } else frame.bytes = bytes.subarray(count[0]);
    }
    if (connection.closing && (!queue.length || Date.now() >= connection.closing)) close(id, connection);
  }

  function poll() {
    try {
      accept();
      for (const [id, connection] of connections) transfer(id, connection);
      timer = setTimeout(poll, connections.size ? 4 : 15);
    } catch (error) {
      stop();
      throw error;
    }
  }

  input.on('line', (line) => {
    const separator = line.indexOf(' ');
    const ack = line.startsWith('+');
    const id = line.slice(ack ? 1 : 0, separator);
    const connection = connections.get(id);
    if (!connection || connection.closing) return;
    const bytes = Buffer.from(line.slice(separator + 1), 'base64');
    if (bytes.length === 0) connection.closing = Date.now() + 5000;
    else if (connection.buffered + bytes.length > maxBuffered || connection.queue.length >= 16) close(id, connection);
    else {
      connection.queue.push({ bytes, ack });
      connection.buffered += bytes.length;
    }
  });
  input.once('close', stop);
  output('ready');
  poll();
}

const [operation, target] = process.argv.slice(2);
if (!target || !['listen', 'protect-file', 'audit-file', 'audit-pipe'].includes(operation)) {
  process.exitCode = 2;
} else {
  const expected = ownerDacl();
  if (operation.startsWith('audit-')) audit(operation, target, expected);
  else {
    const descriptor = [null];
    check(ParseDescriptor(expected, 1, descriptor, null), 'ConvertStringSecurityDescriptorToSecurityDescriptor');
    if (operation === 'listen') listen(target, descriptor[0]);
    else {
      try {
        check(SetFileSecurity(target, daclInfo + protectedDaclInfo, descriptor[0]), 'SetFileSecurity');
      } finally {
        LocalFree(descriptor[0]);
      }
    }
  }
}
