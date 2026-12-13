// Workflow validation + execution order.
// Ye file frontend (canvas highlight) aur engine dono ka "contract" hai.
//
// Rules:
//  - Exactly 1 Start aur exactly 1 End node
//  - Start pe incoming edge nahi, End se outgoing edge nahi
//  - Har node ek hi next node pe ja sakta hai (engine sequential hai)
//  - Circular loop nahi hona chahiye
//  - Sab nodes Start se reachable hone chahiye

const NODE_TYPES = ['start', 'payment', 'inventory', 'email', 'end'];

function validateWorkflow(workflow = {}) {
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const edges = Array.isArray(workflow.edges) ? workflow.edges : [];
  const errors = [];
  const add = (code, message, extra = {}) => errors.push({ code, message, ...extra });

  // ----- Nodes -----
  const byId = new Map();
  for (const node of nodes) {
    if (!node || !node.id) {
      add('INVALID_NODE', 'Every node needs an id');
      continue;
    }
    if (byId.has(node.id)) {
      add('DUPLICATE_NODE_ID', `Duplicate node id: ${node.id}`, { nodeId: node.id });
      continue;
    }
    byId.set(node.id, node);
    if (!NODE_TYPES.includes(node.type)) {
      add('UNKNOWN_NODE_TYPE', `Unknown node type "${node.type}"`, { nodeId: node.id });
    }

    const cfg = node.config || {};
    if (cfg.maxAttempts !== undefined) {
      if (!Number.isInteger(cfg.maxAttempts) || cfg.maxAttempts < 1 || cfg.maxAttempts > 10) {
        add('INVALID_CONFIG', 'maxAttempts must be a whole number between 1 and 10', { nodeId: node.id });
      }
    }
    if (cfg.failRate !== undefined) {
      if (typeof cfg.failRate !== 'number' || cfg.failRate < 0 || cfg.failRate > 1) {
        add('INVALID_CONFIG', 'failRate must be a number between 0 and 1', { nodeId: node.id });
      }
    }
  }

  const starts = nodes.filter((n) => n && n.type === 'start');
  const ends = nodes.filter((n) => n && n.type === 'end');
  if (starts.length !== 1) {
    add('START_COUNT', starts.length === 0 ? 'Start node is missing' : 'Only one Start node is allowed');
  }
  if (ends.length !== 1) {
    add('END_COUNT', ends.length === 0 ? 'End node is missing' : 'Only one End node is allowed');
  }

  // ----- Edges -----
  const adj = new Map([...byId.keys()].map((id) => [id, []]));
  for (const edge of edges) {
    const src = byId.get(edge && edge.source);
    const tgt = byId.get(edge && edge.target);
    if (!src || !tgt) {
      add('BAD_EDGE', `Edge ${edge && edge.id} points to a missing node`, { edgeId: edge && edge.id });
      continue;
    }
    if (src.id === tgt.id) {
      add('CYCLE', 'A node cannot connect to itself', { nodeId: src.id, edgeId: edge.id });
      continue;
    }
    if (src.type === 'end') {
      add('INVALID_CONN', 'End node cannot have an outgoing connection', { nodeId: src.id, edgeId: edge.id });
    }
    if (tgt.type === 'start') {
      add('INVALID_CONN', 'Start node cannot have an incoming connection', { nodeId: tgt.id, edgeId: edge.id });
    }
    adj.get(src.id).push(tgt.id);
  }

  for (const [id, targets] of adj) {
    const node = byId.get(id);
    if (targets.length > 1) {
      add('MULTIPLE_OUTGOING', 'A node can connect to only one next node', { nodeId: id });
    }
    if (targets.length === 0 && node.type !== 'end') {
      add('DEAD_END', `"${node.type}" node is not connected to a next node`, { nodeId: id });
    }
  }

  // ----- Cycle detection (DFS) -----
  const color = new Map(); // 1 = visiting, 2 = done
  let cycleFound = false;
  const dfs = (u) => {
    color.set(u, 1);
    for (const v of adj.get(u) || []) {
      if (color.get(v) === 1) return true;
      if (!color.has(v) && dfs(v)) return true;
    }
    color.set(u, 2);
    return false;
  };
  for (const id of adj.keys()) {
    if (!color.has(id) && dfs(id)) {
      cycleFound = true;
      break;
    }
  }
  if (cycleFound) add('CYCLE', 'Circular loop detected');

  // ----- Reachability from Start -----
  if (starts.length === 1 && starts[0].id) {
    const seen = new Set();
    const queue = [starts[0].id];
    while (queue.length) {
      const cur = queue.shift();
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const next of adj.get(cur) || []) queue.push(next);
    }
    for (const id of byId.keys()) {
      if (!seen.has(id)) add('UNREACHABLE', 'Node is not connected to the Start node', { nodeId: id });
    }
  }

  return { valid: errors.length === 0, errors };
}

// Engine ke liye: Start se edges follow karke nodes ko run-order me deta hai.
function getExecutionOrder(workflow = {}) {
  const nodes = workflow.nodes || [];
  const edges = workflow.edges || [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const next = new Map();
  edges.forEach((e) => {
    if (!next.has(e.source)) next.set(e.source, e.target);
  });

  const start = nodes.find((n) => n.type === 'start');
  const order = [];
  const seen = new Set();
  let cur = start ? start.id : null;
  while (cur && byId.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    order.push(byId.get(cur));
    cur = next.get(cur);
  }
  return order;
}

module.exports = { NODE_TYPES, validateWorkflow, getExecutionOrder };