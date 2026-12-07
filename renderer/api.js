'use strict';
// Skickar anrop till den lokala servern. Samma namn som i den gamla skrivbordsversionen.
const rpc = name => async arg => {
  const r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Handelsbord': '1' }, body: JSON.stringify(arg ?? null) });
  return r.json();
};
window.api = {
  getSettings: rpc('settings:get'), saveSettings: rpc('settings:save'),
  account: rpc('account'), positions: rpc('positions'), scan: rpc('scan'), ideas: rpc('ideas'), price: rpc('price'), movers: rpc('movers'), backtest: rpc('backtest'), plan: rpc('plan'),
  timemachine: rpc('timemachine'), order: rpc('order'), cancel: rpc('cancel'),
  funds: rpc('funds'), investor: rpc('investor'),
  updateCheck: rpc('update:check'), updateApply: rpc('update:apply'),
};
