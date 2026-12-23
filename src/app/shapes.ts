// The drawable shape of any saved run, worked out away from the model on screen.
import type { RunMeta } from '../analysis/run';
import type { ImportedModel } from '../import/types';
import type { Shape } from './geometry.worker';
import { ask } from './worker';

export const shapeOf = (model: ImportedModel, m: RunMeta): Promise<Shape> => ask<Shape>({ kind: 'shape', model, placement: { ...m.placement, hidden: new Set(m.placement.hidden), noSeal: new Set(m.placement.noSeal) }, name: m.name });
