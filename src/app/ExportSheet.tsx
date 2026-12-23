import { recorded } from '../analysis/run';
import { useState } from 'react';
import { asTable, csv } from '../export/formats';
import { provenance } from '../export/folder';
import { CATALOGUE } from '../analysis/catalogue';
import { SURFACES } from '../analysis/surface';
import { current } from './engine';
import { badge } from './Explorer';
import { exportAll, exportFilm, exportJson, exportPicture, exportProject, exportReport, exportSurface } from './exports';
import { contextOf } from './paint';
import { Sheet } from './Sheets';
import { set, useApp } from './store';

const SIZES: Record<string, [number, number]> = { 'Full HD': [1920, 1080], '4K': [3840, 2160], '8K': [7680, 4320] };
const go = (f: () => Promise<unknown>) => (): void => { set({ sheet: '' }); void f(); };
export function ExportSheet() {
  const s = useApp(), r = current(), [size, setSize] = useState('4K'), [field, setField] = useState('cp'), ready = !!r && s.phase === 'finished', [w, h] = SIZES[size]!;
  const numbersCsv = async (): Promise<void> => { const x = contextOf(r!, s.kmh), rows = Object.entries(r!.meta.numbers).flatMap(([id]) => { const e = CATALOGUE.find((q) => q.id === id), v = e?.value(x); if (!e || v?.kind !== 'number') return []; const t = asTable(v, e.unit)!; return [[e.name, ...t.rows[0]!, e.unit, e.cls, badge()]]; }); await window.aero.saveFile(`${s.name}.csv`, csv(['Quantity', 'Value', '±', 'Unit', 'Class', 'Trust'], rows, provenance(r!.meta, badge()))); };
  const Row = ({ name, about, onClick, off }: { name: string; about: string; onClick: () => void; off?: boolean }) => <li><div><b>{name}</b><span>{about}</span></div><button type="button" disabled={off} onClick={onClick}>Export</button></li>;
  return <Sheet title="Export">{!ready && <p className="hint">Data exports need a finished run on screen. Pictures and films work at any time.</p>}
    <ul className="runs"><Row name="All data" about="A folder with every quantity, the raw fields, a dictionary and a Python script" off={!ready} onClick={go(exportAll)} /><Row name="Report" about="One HTML page with findings, charts and every number. Print it to make a PDF." off={!ready} onClick={go(exportReport)} /><Row name="Project" about="An .aerolab file that reopens this run on any Mac" off={!ready} onClick={go(exportProject)} /><Row name="Numbers as CSV" about="For a spreadsheet" off={!ready} onClick={go(numbersCsv)} /><Row name="Numbers as JSON" about="With units, meanings, formulas and settings" off={!ready} onClick={go(exportJson)} /></ul>
    <div className="buttons"><select aria-label="Surface quantity" value={field} onChange={(e) => setField(e.target.value)}>{SURFACES.filter((q) => !r || recorded(r.meta, q.id)).map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}</select><button type="button" disabled={!ready} onClick={go(() => exportSurface('glb', field))}>Coloured model, GLB</button><button type="button" disabled={!ready} onClick={go(() => exportSurface('vtp', field))}>For ParaView, VTP</button></div>
    <div className="buttons"><select aria-label="Size" value={size} onChange={(e) => setSize(e.target.value)}>{Object.keys(SIZES).map((q) => <option key={q}>{q}</option>)}</select><button type="button" onClick={go(() => exportPicture(w, h))}>Picture, PNG</button><button type="button" disabled={size === '8K'} title={size === '8K' ? 'Films go up to 4K' : ''} onClick={go(() => exportFilm(w, h))}>10 second film, MP4</button></div>
    <p className="hint">Every export carries the settings, solver version, grid, blockage, ±, class and trust badge.</p></Sheet>;
}
