/**
 * Runs `task` for each item one after another (never in parallel) and returns the items whose task threw.
 */
export const runSequentially = async <T>(items: T[], task: (item: T) => Promise<void>): Promise<T[]> => {
  const failed: T[] = [];
  for (const item of items) {
    try {
      await task(item);
    } catch (error) {
      console.error('Bulk action failed for one item:', error instanceof Error ? error.message : error);
      failed.push(item);
    }
  }
  return failed;
};
