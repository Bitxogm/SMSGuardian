import { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler } from 'react-native';

export interface MultiSelect {
  selectedIds: Set<number>;
  isSelecting: boolean;
  allSelected: boolean;
  toggle: (id: number) => void;
  toggleAll: () => void;
  clear: () => void;
  select: (ids: number[]) => void;
}

/**
 * Selection state for a list of items identified by numeric id.
 * Selection mode is simply "at least one id selected": unselecting the last one leaves it.
 * While selecting, the Android back button clears the selection instead of navigating.
 */
export const useMultiSelect = (ids: number[]): MultiSelect => {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const isSelecting = selectedIds.size > 0;

  // Drop ids that disappeared from the list so counts and bulk actions never target missing rows
  useEffect(() => {
    setSelectedIds(prev => {
      if (prev.size === 0) return prev;
      const available = new Set(ids);
      const next = new Set(Array.from(prev).filter(id => available.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [ids]);

  const allSelected = useMemo(
    () => ids.length > 0 && ids.every(id => selectedIds.has(id)),
    [ids, selectedIds]
  );

  const toggle = useCallback((id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => setSelectedIds(new Set()), []);

  const select = useCallback((nextIds: number[]) => setSelectedIds(new Set(nextIds)), []);

  const toggleAll = useCallback(() => {
    setSelectedIds(allSelected ? new Set() : new Set(ids));
  }, [allSelected, ids]);

  useEffect(() => {
    if (!isSelecting) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      clear();
      return true;
    });
    return () => subscription.remove();
  }, [isSelecting, clear]);

  return { selectedIds, isSelecting, allSelected, toggle, toggleAll, clear, select };
};
