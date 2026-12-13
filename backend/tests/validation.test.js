const { validateWorkflow, getExecutionOrder } = require('../services/validation');

const node = (id, type, config) => ({ id, type, config });
const edge = (source, target) => ({ id: `${source}-${target}`, source, target });
const codes = (result) => result.errors.map((e) => e.code);

describe('validateWorkflow', () => {
  test('valid linear workflow passes', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment'), node('3', 'inventory'), node('4', 'email'), node('5', 'end')],
      edges: [edge('1', '2'), edge('2', '3'), edge('3', '4'), edge('4', '5')],
    });
    expect(result).toEqual({ valid: true, errors: [] });
  });

  test('missing Start node', () => {
    const result = validateWorkflow({
      nodes: [node('2', 'payment'), node('3', 'end')],
      edges: [edge('2', '3')],
    });
    expect(result.valid).toBe(false);
    expect(codes(result)).toContain('START_COUNT');
  });

  test('missing End node', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment')],
      edges: [edge('1', '2')],
    });
    expect(codes(result)).toContain('END_COUNT');
  });

  test('empty workflow reports both start and end missing', () => {
    const result = validateWorkflow({ nodes: [], edges: [] });
    expect(codes(result)).toEqual(expect.arrayContaining(['START_COUNT', 'END_COUNT']));
  });

  test('circular loop is detected', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment'), node('3', 'inventory'), node('4', 'end')],
      edges: [edge('1', '2'), edge('2', '3'), edge('3', '2')],
    });
    expect(codes(result)).toContain('CYCLE');
  });

  test('self loop is rejected', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment'), node('3', 'end')],
      edges: [edge('1', '2'), edge('2', '2'), edge('2', '3')],
    });
    expect(codes(result)).toContain('CYCLE');
  });

  test('invalid connections: into Start and out of End', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment'), node('3', 'end')],
      edges: [edge('1', '2'), edge('2', '3'), edge('2', '1'), edge('3', '2')],
    });
    const invalid = result.errors.filter((e) => e.code === 'INVALID_CONN');
    expect(invalid.length).toBe(2);
    expect(invalid.map((e) => e.nodeId).sort()).toEqual(['1', '3']);
  });

  test('edge pointing to a missing node', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'end')],
      edges: [edge('1', '99')],
    });
    expect(codes(result)).toContain('BAD_EDGE');
  });

  test('disconnected node is unreachable and a dead end', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'end'), node('3', 'email')],
      edges: [edge('1', '2')],
    });
    expect(codes(result)).toEqual(expect.arrayContaining(['UNREACHABLE', 'DEAD_END']));
  });

  test('branching is not allowed', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment'), node('3', 'email'), node('4', 'end')],
      edges: [edge('1', '2'), edge('1', '3'), edge('2', '4'), edge('3', '4')],
    });
    expect(codes(result)).toContain('MULTIPLE_OUTGOING');
  });

  test('unknown node type and duplicate ids', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('1', 'payment'), node('2', 'magic'), node('3', 'end')],
      edges: [],
    });
    expect(codes(result)).toEqual(expect.arrayContaining(['DUPLICATE_NODE_ID', 'UNKNOWN_NODE_TYPE']));
  });

  test('invalid node config', () => {
    const result = validateWorkflow({
      nodes: [node('1', 'start'), node('2', 'payment', { maxAttempts: 0, failRate: 5 }), node('3', 'end')],
      edges: [edge('1', '2'), edge('2', '3')],
    });
    expect(result.errors.filter((e) => e.code === 'INVALID_CONFIG').length).toBe(2);
  });
});

describe('getExecutionOrder', () => {
  test('follows edges from Start', () => {
    const order = getExecutionOrder({
      nodes: [node('c', 'end'), node('a', 'start'), node('b', 'payment')],
      edges: [edge('b', 'c'), edge('a', 'b')],
    });
    expect(order.map((n) => n.id)).toEqual(['a', 'b', 'c']);
  });

  test('does not loop forever on a cycle', () => {
    const order = getExecutionOrder({
      nodes: [node('a', 'start'), node('b', 'payment')],
      edges: [edge('a', 'b'), edge('b', 'a')],
    });
    expect(order.length).toBe(2);
  });
});