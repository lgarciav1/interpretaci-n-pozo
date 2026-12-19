/**
 * Comandos de Quick-look para la paleta (Ctrl/Cmd+K), descubiertos automáticamente.
 */
import type { CommandSource } from '../../ui';
import { useUi } from '../store/ui';
import { enterQuickLook, exitQuickLook, toggleQuickLookSwModels } from './actions';
import { QUICK_LOOK_TABS } from './model';
import { useQuickLook } from './store';

export const commands: CommandSource = () => {
  const quickLook = useUi.getState().quickLook;
  if (!quickLook) {
    return [
      {
        id: 'quick-look:open',
        title: 'Abrir versión Quick-look',
        group: 'Vista',
        keywords: ['quick-look', 'quicklook', 'rapido', 'vistazo', 'histograma', 'saturacion', 'flags', 'indicadores'],
        icon: 'bolt',
        enabled: () => !useUi.getState().presenting,
        run: () => enterQuickLook(),
      },
    ];
  }
  const activeTab = useQuickLook.getState().tab;
  const showSwModels = useQuickLook.getState().showSwModels;
  return [
    {
      id: 'quick-look:exit',
      title: 'Volver a la aplicación completa',
      group: 'Vista',
      keywords: ['salir', 'completa', 'normal', 'quick-look', 'quicklook'],
      icon: 'restore-view',
      run: exitQuickLook,
    },
    ...QUICK_LOOK_TABS.map((t) => ({
      id: `quick-look:tab:${t.id}`,
      title: `Quick-look: ${t.label}`,
      group: 'Quick-look',
      keywords: ['quick-look', 'pestana', t.id, t.label.toLowerCase()],
      icon: t.icon,
      ...(activeTab === t.id ? { detail: 'activa' } : {}),
      run: () => useQuickLook.getState().set({ tab: t.id }),
    })),
    {
      id: 'quick-look:sw-models',
      title: showSwModels ? 'Ocultar modelos de Sw en el visor' : 'Comparar modelos de Sw en el visor',
      group: 'Quick-look',
      keywords: ['archie', 'simandoux', 'indonesia', 'modelos', 'sw', 'comparar'],
      icon: 'compare',
      run: toggleQuickLookSwModels,
    },
  ];
};
