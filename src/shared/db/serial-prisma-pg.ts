import { PrismaPg } from "@prisma/adapter-pg";

export class SerialPrismaPg extends PrismaPg {
  override async connect() {
    const adapter = await super.connect();
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolationLevel) => {
      const transaction = await startTransaction(isolationLevel);
      const queryRaw = transaction.queryRaw.bind(transaction);
      const executeRaw = transaction.executeRaw.bind(transaction);
      let pending = Promise.resolve();

      // Prisma can issue relation queries together, but a transaction has one pg client.
      function enqueue<Result>(run: () => Promise<Result>) {
        const result = pending.then(run);
        // A failed statement still needs to leave the queue available for rollback.
        pending = result.then(() => undefined, () => undefined);
        return result;
      }

      transaction.queryRaw = (query) => enqueue(() => queryRaw(query));
      transaction.executeRaw = (query) => enqueue(() => executeRaw(query));
      return transaction;
    };
    return adapter;
  }
}
