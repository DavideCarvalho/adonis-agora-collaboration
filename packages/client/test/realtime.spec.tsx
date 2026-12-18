import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollaborationProvider } from '../src/context.js';
import { useComments } from '../src/hooks/use_comments.js';
import { useVersions } from '../src/hooks/use_versions.js';
import { createCollabRealtime, type SocketLike, type TransmitLike } from '../src/realtime.js';

const flush = async (count = 8) => {
  for (let i = 0; i < count; i++) await Promise.resolve();
};

function makeTransmit() {
  const channels: string[] = [];
  const deleted: string[] = [];
  const handlers: Array<(message: unknown) => void> = [];
  let stopped = 0;
  let creates = 0;
  const transmit: TransmitLike = {
    subscription(channel) {
      channels.push(channel);
      return {
        async create() {
          creates++;
        },
        onMessage(handler) {
          handlers.push(handler as (message: unknown) => void);
          return () => {
            stopped++;
          };
        },
        async delete() {
          deleted.push(channel);
        },
      };
    },
  };
  return {
    transmit,
    channels,
    deleted,
    handlers,
    get creates() {
      return creates;
    },
    get stopped() {
      return stopped;
    },
    emit(message: unknown) {
      for (const handler of [...handlers]) handler(message);
    },
  };
}

function makeSocket() {
  const listened: Array<{ event: string; handler: (data: unknown) => void }> = [];
  let subscribes = 0;
  let unsubscribes = 0;
  let stopped = 0;
  let connected = 0;
  const channel = {
    listen(event: string, handler: (data: unknown) => void) {
      listened.push({ event, handler });
    },
    async subscribe() {
      subscribes++;
    },
    async unsubscribe() {
      unsubscribes++;
    },
    stopListening() {
      stopped++;
    },
  };
  const socket: SocketLike = {
    async connect() {
      connected++;
    },
    channel() {
      return channel;
    },
  };
  return {
    socket,
    listened,
    emit(data: unknown) {
      for (const entry of [...listened]) entry.handler(data);
    },
    get subscribes() {
      return subscribes;
    },
    get unsubscribes() {
      return unsubscribes;
    },
    get stopped() {
      return stopped;
    },
    get connected() {
      return connected;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createCollabRealtime — polling', () => {
  it('defaults to polling and filters by docName/resource', () => {
    vi.useFakeTimers();
    const calls: unknown[] = [];
    const stop = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: { transport: 'poll', intervalMs: 1_000 },
      onChange: (payload) => calls.push(payload),
    });

    vi.advanceTimersByTime(2_500);
    expect(calls).toEqual([
      { docName: 'docs/1', resource: 'comments' },
      { docName: 'docs/1', resource: 'comments' },
    ]);

    stop();
    vi.advanceTimersByTime(5_000);
    expect(calls).toHaveLength(2);
  });

  it('realtime: false and poll: false disable automatic refreshes', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const stopA = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: false,
      onChange,
    });
    const stopB = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: { transport: 'poll', intervalMs: 100 },
      poll: false,
      onChange,
    });
    vi.advanceTimersByTime(1_000);
    expect(onChange).not.toHaveBeenCalled();
    stopA();
    stopB();
  });
});

describe('createCollabRealtime — transmit', () => {
  it('subscribes, filters payloads and unsubscribes cleanly', async () => {
    const fake = makeTransmit();
    const calls: unknown[] = [];
    const stop = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: { transport: 'transmit', transmit: fake.transmit, channel: 'docs' },
      onChange: (payload) => calls.push(payload),
    });
    await flush();

    expect(fake.channels).toEqual(['docs']);
    expect(fake.creates).toBe(1);
    expect(fake.handlers).toHaveLength(1);

    fake.emit({ docName: 'docs/2', resource: 'comments' });
    fake.emit({ docName: 'docs/1', resource: 'versions' });
    fake.emit({ docName: 'docs/1', resource: 'comments' });
    expect(calls).toEqual([{ docName: 'docs/1', resource: 'comments' }]);

    stop();
    expect(fake.stopped).toBe(1);
    await flush();
    expect(fake.deleted).toEqual(['docs']);
  });

  it('shares one subscription per transport and channel across subscribers', async () => {
    const fake = makeTransmit();
    const first: unknown[] = [];
    const second: unknown[] = [];
    const stopA = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: { transport: 'transmit', transmit: fake.transmit },
      onChange: (payload) => first.push(payload),
    });
    const stopB = createCollabRealtime({
      docName: 'docs/1',
      resource: 'versions',
      realtime: { transport: 'transmit', transmit: fake.transmit },
      onChange: (payload) => second.push(payload),
    });
    await flush();

    expect(fake.channels).toEqual(['collaboration']);
    expect(fake.creates).toBe(1);
    expect(fake.handlers).toHaveLength(1);
    fake.emit({ docName: 'docs/1', resource: 'comments' });
    fake.emit({ docName: 'docs/1', resource: 'versions' });
    expect(first).toEqual([{ docName: 'docs/1', resource: 'comments' }]);
    expect(second).toEqual([{ docName: 'docs/1', resource: 'versions' }]);

    stopA();
    expect(fake.deleted).toEqual([]);
    stopB();
    await flush();
    expect(fake.deleted).toEqual(['collaboration']);
  });

  it('degrades to polling when subscribe fails', async () => {
    vi.useFakeTimers();
    const calls: unknown[] = [];
    const transmit: TransmitLike = {
      subscription() {
        return {
          create: async () => {
            throw new Error('sse down');
          },
          onMessage() {
            return () => {};
          },
          delete: async () => {},
        };
      },
    };
    const stop = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: { transport: 'transmit', transmit, intervalMs: 500 },
      onChange: (payload) => calls.push(payload),
    });
    await flush();
    vi.advanceTimersByTime(1_100);
    expect(calls.length).toBe(2);
    stop();
  });
});

describe('createCollabRealtime — socket', () => {
  it('listens to `changed`, filters payloads and unsubscribes', async () => {
    const fake = makeSocket();
    const calls: unknown[] = [];
    const stop = createCollabRealtime({
      docName: 'docs/1',
      resource: ['comments', 'versions'],
      realtime: { transport: 'socket', socket: fake.socket, channel: 'collab' },
      onChange: (payload) => calls.push(payload),
    });
    await flush();

    expect(fake.connected).toBe(1);
    expect(fake.subscribes).toBe(1);
    expect(fake.listened.map((entry) => entry.event)).toEqual(['changed']);

    fake.emit({ docName: 'docs/2', resource: 'comments' });
    fake.emit({ docName: 'docs/1', resource: 'presence' });
    fake.emit({ docName: 'docs/1', resource: 'versions' });
    expect(calls).toEqual([{ docName: 'docs/1', resource: 'versions' }]);

    stop();
    await flush();
    expect(fake.stopped).toBe(1);
    expect(fake.unsubscribes).toBe(1);
  });

  it('degrades to polling when subscribe fails', async () => {
    vi.useFakeTimers();
    const calls: unknown[] = [];
    const socket: SocketLike = {
      channel() {
        return {
          listen() {},
          async subscribe() {
            throw new Error('ws down');
          },
        };
      },
    };
    const stop = createCollabRealtime({
      docName: 'docs/1',
      resource: 'comments',
      realtime: { transport: 'socket', socket, intervalMs: 400 },
      onChange: (payload) => calls.push(payload),
    });
    await flush();
    vi.advanceTimersByTime(900);
    expect(calls.length).toBe(2);
    stop();
  });
});

const comments = [
  {
    id: 'c1',
    documentName: 'docs/9',
    space: 'text',
    anchor: { kind: 'text-range', start: 0, end: 4, selectedText: 'ola' },
    body: 'revisar',
    userId: 'u1',
    authorName: null,
    resolvedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: null,
  },
];
const versions = [
  { id: 'v1', createdAt: new Date().toISOString(), createdBy: null, label: null, seq: 1 },
];
const page = <T,>(data: T[]) => ({
  data,
  meta: { total: data.length, perPage: 50, currentPage: 1, lastPage: 1, firstPage: 1 },
});

function makeWrapper(realtime?: Parameters<typeof CollaborationProvider>[0]['realtime']) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = input.toString();
    if (url.includes('/comments')) return Response.json(page(comments));
    if (url.includes('/versions')) return Response.json(page(versions));
    return new Response('not found', { status: 404 });
  });
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    createElement(
      CollaborationProvider,
      {
        baseUrl: 'https://api.app',
        fetchImpl: fetchMock as typeof fetch,
        ...(realtime !== undefined ? { realtime } : {}),
      },
      children,
    );
  const listCalls = (path: string) =>
    fetchMock.mock.calls.filter((call) => String(call[0]).includes(path)).length;
  return { wrapper, fetchMock, listCalls };
}

describe('hooks react to realtime notifications', () => {
  it('infers transmit/socket from { transmit } / { socket } provider config like flags', async () => {
    const fake = makeTransmit();
    const { wrapper, listCalls } = makeWrapper({ transmit: fake.transmit });
    const { result } = renderHook(() => useComments({ docName: 'docs/9' }), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await flush();
    expect(fake.channels).toEqual(['collaboration']);
    const initial = listCalls('/comments');
    await act(async () => {
      fake.emit({ docName: 'docs/9', resource: 'comments' });
      await flush();
    });
    await waitFor(() => expect(listCalls('/comments')).toBeGreaterThan(initial));

    const socketFake = makeSocket();
    const second = makeWrapper({ socket: socketFake.socket });
    const { result: versionsResult } = renderHook(() => useVersions({ docName: 'docs/9' }), {
      wrapper: second.wrapper,
    });
    await waitFor(() => expect(versionsResult.current.loading).toBe(false));
    await flush();
    expect(socketFake.listened).toHaveLength(1);
  });

  it('keeps polling when a string transport has no injected client', async () => {
    const { wrapper, listCalls } = makeWrapper('transmit');
    const { result } = renderHook(
      () => useComments({ docName: 'docs/9', realtime: { intervalMs: 10 } }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    const initial = listCalls('/comments');
    await waitFor(() => expect(listCalls('/comments')).toBeGreaterThan(initial));
  });

  it('useComments refreshes on matching comments events only', async () => {
    const fake = makeTransmit();
    const { wrapper, listCalls } = makeWrapper({
      transport: 'transmit',
      transmit: fake.transmit,
    });
    const { result } = renderHook(() => useComments({ docName: 'docs/9' }), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await flush();
    const initial = listCalls('/comments');

    await act(async () => {
      fake.emit({ docName: 'docs/9', resource: 'versions' });
      await flush();
    });
    expect(listCalls('/comments')).toBe(initial);

    await act(async () => {
      fake.emit({ docName: 'docs/9', resource: 'comments' });
      await flush();
    });
    await waitFor(() => expect(listCalls('/comments')).toBeGreaterThan(initial));
  });

  it('useVersions refreshes on versions events', async () => {
    const fake = makeSocket();
    const { wrapper, listCalls } = makeWrapper({
      transport: 'socket',
      socket: fake.socket,
    });
    const { result } = renderHook(() => useVersions({ docName: 'docs/9' }), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await flush();
    expect(fake.listened).toHaveLength(1);
    const initial = listCalls('/versions');

    await act(async () => {
      fake.emit({ docName: 'docs/9', resource: 'versions' });
      await flush();
    });
    await waitFor(() => expect(listCalls('/versions')).toBeGreaterThan(initial));
  });

  it('polls by default and honours realtime: false / poll: false', async () => {
    const { wrapper, listCalls } = makeWrapper({ transport: 'poll', intervalMs: 10 });
    const { result } = renderHook(() => useComments({ docName: 'docs/9' }), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const initial = listCalls('/comments');
    await waitFor(() => expect(listCalls('/comments')).toBeGreaterThan(initial));
  });

  it('disables polling with realtime: false and poll: false', async () => {
    const { wrapper, listCalls } = makeWrapper({ transport: 'poll', intervalMs: 10 });
    const { result } = renderHook(() => useComments({ docName: 'docs/9', realtime: false }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(listCalls('/comments')).toBe(1);

    const second = makeWrapper({ transport: 'poll', intervalMs: 10 });
    const { result: pollResult } = renderHook(
      () => useVersions({ docName: 'docs/9', poll: false }),
      { wrapper: second.wrapper },
    );
    await waitFor(() => expect(pollResult.current.loading).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(second.listCalls('/versions')).toBe(1);
  });
});
