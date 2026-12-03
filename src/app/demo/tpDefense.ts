/**
 * Receta pura para armar el proyecto del TP en «Modo defensa» con los parámetros validados del Excel,
 * datos reales embebidos (MDT, corona con ley potencial aplicada en B y D, y RI) y vistas de presentación.
 * Sin React ni stores: testeable en Vitest.
 */
import type { SavedView } from '../../core/display';
import type { SourceRef } from '../../core/interpretation';
import type { ParamValue } from '../../core/params';
import { addPointSet } from '../../core/state/pointSets';
import {
  addWell,
  getWellEntry,
  setActiveWell,
  setOverlaySetting,
  setParam,
  setSource,
  setStepMark,
  type Project,
} from '../../core/state/project';
import { setTrendZone, updateTrend } from '../../core/state/trends';
import { saveView } from '../../core/state/views';
import type { Well } from '../../core/well';
import { readWellFile } from '../../io';
import { applyKPhiModel } from '../../modules/core/model';
import { kphiTrends } from '../../modules/core/series';
import { addTpCore, TP_CORE_VIEW, tpCoreSet } from '../../modules/core/tp';
import { addTpRi, tpRiSet } from '../../modules/core-calibration/tpRi';
import { MDT_OVERLAY_ID } from '../../modules/mdt/model';
import { TP_MDT_VIEW, tpMdtSet } from '../../modules/mdt/tp';

import { TP_DEFENSE_WELL_ID } from './ids';

export { TP_DEFENSE_WELL_ID };
export const TP_DEFENSE_WELL_NAME = 'Pozo del TP';
export const TP_DEFENSE_PROJECT_NAME = 'TP · Modo defensa';

const VALIDATED_SOURCES: Readonly<Record<string, SourceRef>> = {
  PHIS: { kind: 'module', moduleId: 'phi-sonic-wyllie' },
  PHIE: { kind: 'module', moduleId: 'phie-shale-corrected' },
  RW: { kind: 'module', moduleId: 'rw-manual' },
  SW: { kind: 'module', moduleId: 'sw-archie' },
};

const VALIDATED_GLOBAL_PARAMS: Readonly<Record<string, ParamValue>> = {
  'vsh.method': 'linear',
  'phi-density.rhoMa': 2.65,
  'phi-density.rhoFl': 1,
  'phi-sonic-wyllie.dtFl': 189,
  'phi-sonic-wyllie.cp': 1,
  'phie-shale-corrected.phiSh': 0.25,
  'rw-manual.rwRef': 0.02,
  'rw-manual.correct': false,
  a: 1,
  m: 2.22,
  n: 2.059,
  permCutoffOn: false,
  'flow-capacity.filter': 'netPay',
};

function applyParamEntries(
  project: Project,
  wellId: string,
  entries: Readonly<Record<string, ParamValue>>,
  zoneId: string | null,
): Project {
  let next = project;
  for (const [key, value] of Object.entries(entries)) {
    next = setParam(next, wellId, key, value, zoneId);
  }
  return next;
}

/**
 * Carga el pozo del TP con la configuración validada contra el Excel en un proyecto.
 * Si ya existe `TP_DEFENSE_WELL_ID`, lo activa sin duplicar pozo, conjuntos de puntos ni vistas.
 */
export function applyTpDefenseToProject(project: Project, csvText: string): { project: Project; well: Well } {
  const existing = project.wells.find((w) => w.well.id === TP_DEFENSE_WELL_ID);
  if (existing) {
    return { project: setActiveWell(project, TP_DEFENSE_WELL_ID), well: existing.well };
  }

  const parsed = readWellFile(csvText, 'pozo_tp_perfiles.csv');
  const well: Well = { ...parsed.well, id: TP_DEFENSE_WELL_ID, name: TP_DEFENSE_WELL_NAME };

  const requireZone = (name: string) => {
    const zone = parsed.zones.find((z) => z.name === name);
    if (!zone) throw new Error(`Falta la zona ${name} en los datos del TP.`);
    return zone;
  };
  const zoneA = requireZone('A');
  const zoneB = requireZone('B');
  const zoneD = requireZone('D');

  let next = addWell(project, well, parsed.zones);
  next = setActiveWell(next, well.id);
  if (project.wells.length === 0 && project.name === 'Proyecto sin nombre') {
    next = { ...next, name: TP_DEFENSE_PROJECT_NAME };
  }
  next = setStepMark(next, well.id, 'qc', 'done');

  for (const [port, ref] of Object.entries(VALIDATED_SOURCES)) {
    next = setSource(next, well.id, port, ref);
  }

  next = applyParamEntries(next, well.id, VALIDATED_GLOBAL_PARAMS, null);
  next = applyParamEntries(
    next,
    well.id,
    {
      grClean: 60,
      grShale: 110,
      'phit.method': 'densityNeutronGas',
    },
    zoneA.id,
  );
  next = applyParamEntries(
    next,
    well.id,
    {
      grClean: 45,
      grShale: 95,
      'phit.method': 'sonic',
      dtMa: 54,
      vshCutoff: 0.15,
      phiCutoff: 0.12,
      swCutoff: 0.5,
      area: 1,
      fluid: 'oil',
      bo: 1.2,
    },
    zoneB.id,
  );

  // Datos reales de laboratorio del TP: MDT (coloreado por drawdown), corona (ley potencial) y RI.
  next = addPointSet(next, well.id, tpMdtSet('tp-mdt'));
  next = setOverlaySetting(next, MDT_OVERLAY_ID, 'pointColor', 'drawdown');

  const coreSet = tpCoreSet('tp-core');
  next = addTpCore(next, well.id, coreSet, 'tp-core-trend');
  next = updateTrend(next, well.id, 'tp-core-trend', { model: 'power' });

  for (const [zone, useAsSource] of [
    [zoneB, false],
    [zoneD, true],
  ] as const) {
    next = setTrendZone(next, well.id, 'tp-core-trend', zone.id);
    const trend = kphiTrends(coreSet, getWellEntry(next, well.id).interpretation)[0];
    if (trend?.model) {
      next = applyKPhiModel(next, well.id, trend.model, {
        zoneId: zone.id,
        useAsSource,
        trace: trend.trace,
      });
    }
  }
  next = setTrendZone(next, well.id, 'tp-core-trend', zoneB.id);

  next = addTpRi(next, well.id, tpRiSet('tp-ri'));

  // Vistas guardadas listas para el recorrido en pantalla limpia (panel Vistas → Modo defensa).
  const topWell = well.depth.values[0]!;
  const baseWell = well.depth.values[well.depth.values.length - 1]!;
  const curatedViews: SavedView[] = [
    {
      id: 'tp-def-v1',
      name: 'Zona B · Net pay y perfiles',
      wellId: well.id,
      workspace: 'petrophysics',
      top: zoneB.top,
      base: zoneB.base,
      tracks: null,
      templateName: 'De fábrica',
      zoneId: zoneB.id,
      zoneName: zoneB.name,
      panel: 'results',
    },
    {
      id: 'tp-def-v2',
      name: 'Crossplot densidad–neutrón (Zona A)',
      wellId: well.id,
      workspace: 'petrophysics',
      top: zoneA.top,
      base: zoneA.base,
      tracks: null,
      templateName: 'De fábrica',
      zoneId: zoneA.id,
      zoneName: zoneA.name,
      panel: 'crossplot',
    },
    {
      id: 'tp-def-v3',
      name: 'Presiones MDT y drawdown',
      wellId: well.id,
      workspace: 'petrophysics',
      top: TP_MDT_VIEW[0],
      base: TP_MDT_VIEW[1],
      tracks: null,
      templateName: 'De fábrica',
      zoneId: null,
      panel: 'mdt',
    },
    {
      id: 'tp-def-v4',
      name: 'Corona · modelo k–φ (Zona B)',
      wellId: well.id,
      workspace: 'petrophysics',
      top: TP_CORE_VIEW[0],
      base: TP_CORE_VIEW[1],
      tracks: null,
      templateName: 'De fábrica',
      zoneId: zoneB.id,
      zoneName: zoneB.name,
      panel: 'core',
    },
    {
      id: 'tp-def-v5',
      name: 'Pozo completo · sumario por zona',
      wellId: well.id,
      workspace: 'petrophysics',
      top: topWell,
      base: baseWell,
      tracks: null,
      templateName: 'De fábrica',
      zoneId: null,
      panel: 'results',
    },
  ];
  for (const view of curatedViews) {
    next = saveView(next, view);
  }

  return { project: next, well: getWellEntry(next, well.id).well };
}
