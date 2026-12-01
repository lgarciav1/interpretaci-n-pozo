import type { CommandSource } from '../../ui';
import { selectActiveEntry, useProject } from '../store/project';
import { useUi } from '../store/ui';

export const commands: CommandSource = () => {
  const entry = selectActiveEntry(useProject.getState());
  if (!entry) return [];
  return [
    {
      id: 'journal:open',
      title: 'Abrir la bitácora de decisiones',
      group: 'Proyecto',
      keywords: ['diario', 'justificación', 'evidencia'],
      run: () => useUi.getState().set({ decisionJournal: 'list' }),
    },
    {
      id: 'journal:new',
      title: 'Registrar decisión',
      group: 'Proyecto',
      keywords: ['bitácora', 'diario', 'justificación'],
      run: () => useUi.getState().set({ decisionJournal: 'new' }),
    },
  ];
};
