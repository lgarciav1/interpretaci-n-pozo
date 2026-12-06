/**
 * Pozo del TP preconfigurado en «Modo defensa» para el proyecto activo (Inicio y paleta de comandos):
 * lo agrega con los parámetros validados del Excel, datos embebidos y vistas guardadas, o lo activa si ya está.
 */
import { setActiveWell } from '../../core/state/project';
import type { Well } from '../../core/well';
import { toast } from '../../ui';
import { computeQc, setWellQc } from '../store/qc';
import { useProject } from '../store/project';
import { useUi } from '../store/ui';
import { closeHome } from '../home/actions';
import { applyTpDefenseToProject, TP_DEFENSE_WELL_ID } from './tpDefense';

export { TP_DEFENSE_WELL_ID };

/** Carga el pozo del TP en «Modo defensa» (o lo activa si ya existe en el proyecto). */
export async function loadTpDefenseWell(): Promise<boolean> {
  const current = useProject.getState().project;
  if (current.wells.some((w) => w.well.id === TP_DEFENSE_WELL_ID)) {
    if (current.activeWellId !== TP_DEFENSE_WELL_ID) {
      useProject.getState().commit('Cambiar de pozo', (p) => setActiveWell(p, TP_DEFENSE_WELL_ID));
    }
    useUi.getState().set({ workspace: 'petrophysics', activeStepId: null, activeModuleId: null, editingZoneId: null });
    useUi.getState().setTaskSpace('defend');
    closeHome();
    return true;
  }

  const { default: csvText } = await import('../../../datos/pozo_tp_perfiles.csv?raw');
  let loadedWell: Well | null = null;
  let alreadyLoaded = false;

  useProject.getState().commit('Cargar el pozo del TP (modo defensa)', (p) => {
    alreadyLoaded = p.wells.some((w) => w.well.id === TP_DEFENSE_WELL_ID);
    const res = applyTpDefenseToProject(p, csvText);
    loadedWell = res.well;
    return res.project;
  });

  if (loadedWell && !alreadyLoaded) {
    setWellQc(loadedWell, computeQc(loadedWell));
  }
  useUi.getState().set({ workspace: 'petrophysics', activeStepId: null, activeModuleId: null, editingZoneId: null });
  useUi.getState().setTaskSpace('defend');
  closeHome();

  if (!alreadyLoaded) {
    toast({
      tone: 'ok',
      title: 'Modo defensa listo',
      description: 'Pozo del TP cargado con los parámetros del Excel, MDT, corona, RI y vistas de presentación.',
    });
  }
  return true;
}
