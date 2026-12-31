// Real SQLite in memory (node:sqlite, Node >= 22.13) behind the react-native-sqlite-storage API
jest.mock('react-native-sqlite-storage', () => {
  const { DatabaseSync } = require('node:sqlite');

  const run = (db: any, sql: string, params: unknown[]) => {
    const stmt = db.prepare(sql);
    if (/^\s*(SELECT|PRAGMA)/i.test(sql)) {
      const rows = stmt.all(...params);
      return { rows: { length: rows.length, item: (i: number) => rows[i] }, rowsAffected: 0 };
    }
    const result = stmt.run(...params);
    return {
      rows: { length: 0, item: () => undefined },
      rowsAffected: Number(result.changes),
      insertId: Number(result.lastInsertRowid),
    };
  };

  const openDatabase = async () => {
    mockState.db = mockState.db ?? new DatabaseSync(':memory:');
    const db = mockState.db;
    return {
      executeSql: async (sql: string, params: unknown[] = []) => [run(db, sql, params)],

      // Same contract as the plugin: statements queued synchronously inside fn run after it returns,
      // between BEGIN and COMMIT; any failing statement rolls everything back and rejects.
      transaction: (fn: (tx: any) => void) => {
        mockState.transactionCalls++;
        const queue: { sql: string; params: unknown[] }[] = [];
        let finalized = false;
        const tx = {
          executeSql: (sql: string, params: unknown[] = []) => {
            if (finalized) throw new Error('InvalidStateError: This transaction is already finalized');
            queue.push({ sql, params });
            return new Promise(() => {});
          },
        };
        fn(tx);
        finalized = true;

        db.exec('BEGIN');
        let deletes = 0;
        try {
          for (const { sql, params } of queue) {
            if (/^\s*DELETE/i.test(sql)) {
              deletes++;
              mockState.executedDeletes.push(params.length);
              if (mockState.failOnDelete === deletes) throw new Error('disk I/O error');
            }
            run(db, sql, params);
          }
          db.exec('COMMIT');
          return Promise.resolve(tx);
        } catch (error) {
          db.exec('ROLLBACK');
          return Promise.reject(error);
        }
      },
    };
  };

  return {
    __esModule: true,
    default: { DEBUG: () => {}, enablePromise: () => {}, openDatabase },
  };
});

const mockState: {
  db: any;
  transactionCalls: number;
  executedDeletes: number[];
  failOnDelete: number | null;
} = { db: null, transactionCalls: 0, executedDeletes: [], failOnDelete: null };

import { databaseService } from '../src/services/DatabaseService';

const insertInbox = (n: number): number[] => {
  const stmt = mockState.db.prepare('INSERT INTO inbox (phone_number, message_content, timestamp) VALUES (?, ?, ?)');
  return Array.from({ length: n }, (_, i) => Number(stmt.run(`+3460000${i}`, `inbox ${i}`, 1760000000000 + i).lastInsertRowid));
};

const insertQuarantine = (n: number): number[] => {
  const stmt = mockState.db.prepare(
    'INSERT INTO quarantined_sms (phone_number, message_content, quarantine_reason, threat_level, timestamp) VALUES (?, ?, ?, ?, ?)'
  );
  return Array.from({ length: n }, (_, i) =>
    Number(stmt.run(`+3461000${i}`, `quarantine ${i}`, 'test', 'suspicious', 1760000000000 + i).lastInsertRowid)
  );
};

const remainingIds = (table: string): number[] =>
  mockState.db.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map((r: { id: number }) => r.id);

const cases = [
  {
    name: 'inbox',
    table: 'inbox',
    insert: insertInbox,
    bulkDelete: (ids: number[]) => databaseService.deleteInboxMessages(ids),
    freshDelete: (svc: typeof databaseService, ids: number[]) => svc.deleteInboxMessages(ids),
  },
  {
    name: 'quarantine',
    table: 'quarantined_sms',
    insert: insertQuarantine,
    bulkDelete: (ids: number[]) => databaseService.deleteQuarantinedSMSBatch(ids),
    freshDelete: (svc: typeof databaseService, ids: number[]) => svc.deleteQuarantinedSMSBatch(ids),
  },
];

describe.each(cases)('DatabaseService bulk delete ($name)', ({ table, insert, bulkDelete, freshDelete }) => {
  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    await databaseService.initialize();
  });

  beforeEach(() => {
    mockState.db.exec(`DELETE FROM ${table}`);
    mockState.transactionCalls = 0;
    mockState.executedDeletes = [];
    mockState.failOnDelete = null;
  });

  it('deletes exactly the given rows and keeps the others', async () => {
    const [a, b, c, d, e] = insert(5);

    await bulkDelete([a, c, e]);

    expect(remainingIds(table)).toEqual([b, d]);
    expect(mockState.transactionCalls).toBe(1);
  });

  it('ignores duplicated ids', async () => {
    const [a, b] = insert(2);

    await bulkDelete([a, a, a]);

    expect(remainingIds(table)).toEqual([b]);
    expect(mockState.executedDeletes).toEqual([1]);
  });

  it('does nothing for an empty list, without opening a transaction', async () => {
    const ids = insert(3);

    await bulkDelete([]);

    expect(remainingIds(table)).toEqual(ids);
    expect(mockState.transactionCalls).toBe(0);
  });

  it('deletes 1200 rows in one transaction with 3 DELETE statements of at most 500 ids', async () => {
    const ids = insert(1200);
    const [keep] = insert(1);

    await bulkDelete(ids);

    expect(remainingIds(table)).toEqual([keep]);
    expect(mockState.transactionCalls).toBe(1);
    expect(mockState.executedDeletes).toEqual([500, 500, 200]);
  });

  it('rolls back every chunk and rejects when the second DELETE fails', async () => {
    const ids = insert(1200);
    mockState.failOnDelete = 2;

    await expect(bulkDelete(ids)).rejects.toThrow('disk I/O error');

    expect(remainingIds(table)).toEqual(ids);
    expect(mockState.executedDeletes).toEqual([500, 500]);
  });

  it('throws when the database is not initialized', async () => {
    let fresh: typeof databaseService;
    jest.isolateModules(() => {
      fresh = require('../src/services/DatabaseService').databaseService;
    });
    await expect(freshDelete(fresh!, [1, 2])).rejects.toThrow('Database not initialized');
  });
});
