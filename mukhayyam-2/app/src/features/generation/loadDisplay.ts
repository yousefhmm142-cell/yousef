import { applyGeneratorLoadChanges, generatorRecordedLoads, readingMean, type GeneratorLoadValues } from '../sheets/generatorHours'
import type {Action} from '../../data/actions'
import {loadAverage,readBandValues,hasBandValues,type LoadUnit} from '../sheets/loads'
import {loadKva,logLoads,type GeneratorLog} from './model'
export type GeneratorLoadReading=GeneratorLoadValues & {generator_id:number;load_unit:LoadUnit}
/** A display-only projection: never write shared readings back into generation drafts. */
export function displayGeneratorLog(log:GeneratorLog,rows:GeneratorLoadReading[],actions:Action[],cached:GeneratorLoadReading[]=[]):GeneratorLog{
 const entered=rows.find(r=>r.generator_id===log.generatorId)
 const queued=actions.filter(a=>Number(a.row?.p_generator)===log.generatorId)
 const fallback=cached.find(r=>r.generator_id===log.generatorId)
 const source=entered ?? (!log.storedLoads && fallback && hasBandValues(readBandValues(fallback.band_loads))?fallback:undefined)
 if(!source && !queued.length)return log
 let values={band_loads:source?.band_loads ?? log.bandLoads,hourly_loads:source ? source.hourly_loads : log.hourlyLoads}
 const next={...log,loadUnit:source?.load_unit ?? log.loadUnit,loads:[null,null,null] as GeneratorLog['loads'],bandLoads:readBandValues(source?.band_loads ?? log.bandLoads)}
 for(const a of queued){
  const changes=a.row?.p_changes as Record<string,number|null> | undefined
  values=applyGeneratorLoadChanges(values,changes ?? {})
  if(a.row?.p_unit==='A' || a.row?.p_unit==='kW')next.loadUnit=a.row.p_unit
 }
 return {...next,bandLoads:readBandValues(values.band_loads),hourlyLoads:values.hourly_loads}
}
export function generatorLoadSummary(log:GeneratorLog,capacity:number|null|undefined,voltage:number){
 const carried=logLoads(log)
 const peak=carried?Math.max(...carried.loads.filter((v):v is number=>v!==null)):null
 const average=readingMean(generatorRecordedLoads({band_loads:log.bandLoads,hourly_loads:log.hourlyLoads})) ?? (carried?loadAverage(carried.loads):null)
 const kva=carried?loadKva(carried.loads,log.loadUnit,voltage):null
 return {peak,average,kva,percent:kva!==null && capacity && capacity>0?kva/capacity*100:null,hourly:!!carried && !carried.byPhase}
}
