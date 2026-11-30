const invalid = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};
function text(value, max) {
  if (typeof value !== 'string' || value.length > max) invalid('Enter text within the character limit.');
  return value.trim();
}
function target(state, id) {
  const item = state.targets.find((row) => row.id === id);
  if (!item) invalid('Choose an available target.');
  return item;
}
export function tableAction(state, action, input) {
  if (action === 'row') {
    if (state.rows.length >= 30) invalid('This table already has 30 rows.');
    state.rows.push({ id: state.nextId++, label: '', value: null });
  } else if (action === 'cell') {
    const row = state.rows.find((r) => r.id === input.row);
    if (!row) invalid('Choose a row.');
    if (input.column === 'label') row.label = text(input.value, 48);
    else if (input.column === 'value') {
      if (input.value !== null && (!Number.isFinite(input.value) || Math.abs(input.value) > 1000000))
        invalid('Enter a number or leave the cell blank.');
      row.value = input.value;
    } else invalid('Choose a column.');
  } else if (action === 'tableStyle') {
    state.headers = [text(input.labelHeader, 48), text(input.valueHeader, 48)];
    state.unit = text(input.unit, 20);
    state.chart = input.chart === true;
  } else if (action === 'sortRows') {
    state.rows.sort((a, b) =>
      a.value === null ? Number(b.value !== null) : b.value === null ? -1 : a.value - b.value || a.id - b.id,
    );
  } else invalid('Choose an available table action.');
}
export function labelAction(state, action, input) {
  if (action === 'newLabel' || action === 'newTarget') {
    const list = action === 'newLabel' ? state.labels : state.targets;
    if (list.length >= 24) invalid('Start another diagram for additional labels or targets.');
    const name = text(input.text, 60);
    if (!name) invalid('Enter a name.');
    list.push({
      id: state.nextId++,
      text: name,
      ...(action === 'newLabel'
        ? { targetId: null }
        : { x: 15 + (list.length % 4) * 20, y: 20 + Math.floor(list.length / 4) * 10 }),
    });
  } else if (action === 'positionTarget') {
    const item = target(state, input.target);
    if (![input.x, input.y].every((n) => Number.isInteger(n) && n >= 5 && n <= 95))
      invalid('Keep the target on the diagram.');
    Object.assign(item, { x: input.x, y: input.y });
  } else if (action === 'detachLabel') {
    const label = state.labels.find(l => l.id === input.label);
    if (!label) invalid('Choose a label.');
    label.targetId = null;
  } else if (action === 'attach') {
    const label = state.labels.find((l) => l.id === input.label);
    if (!label) invalid('Choose a label.');
    const dest=target(state,input.target).id;
    if(state.onePerTarget) for(const other of state.labels) if(other!==label && other.targetId===dest) other.targetId=null;
    label.targetId=dest;
  } else invalid('Choose an available labeling action.');
}
