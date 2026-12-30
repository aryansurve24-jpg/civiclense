export const modules = [
  { id: 'overview', label: 'Overview Dashboard', group: 'CORE' },
  { id: 'map', label: 'Ward Intelligence Map', group: 'CORE' },
  { id: 'intelligence', label: 'AI Intelligence Centre', group: 'CORE' },
  { id: 'inspections', label: 'Inspection Management', group: 'CORE' },
  { id: 'analytics', label: 'Equity & Performance', group: 'CORE' },
  { id: 'routes', label: 'Route Planner', group: 'OPTIONAL' },
  { id: 'citizen', label: 'Citizen Reporting', group: 'OPTIONAL' },
]
export const candidates = [
  { id:'CL-001', title:'Low-lying drainage hotspot', type:'Drainage', zone:'North', priority:3.60, confidence:82, freshness:'2 days ago', status:'Pending' },
  { id:'CL-002', title:'Possible missed collection cluster', type:'Waste', zone:'East', priority:2.88, confidence:76, freshness:'1 day ago', status:'Pending' },
  { id:'CL-003', title:'Road-surface inspection flag', type:'Road', zone:'South', priority:1.75, confidence:61, freshness:'8 days ago', status:'Review' },
]
export const heatmap = Array.from({length: 364}, (_, i) => ({
  day: i, value: i % 11 === 0 ? 0 : (i * 7 + Math.floor(i / 9)) % 5
}))
