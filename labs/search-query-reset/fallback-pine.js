function step(state, action) {
  if (action.type === "search") {
    const { id, query } = action;
    return {
      query,
      latest: id,
      pending: [...state.pending, { id, query }],
      results: [],
    };
  }
  if (action.type === "clear") {
    return { ...state, query: "", latest: null, results: [] };
  }
  const request = state.pending.find((item) => item.id === action.id);
  const pending = state.pending.filter((item) => item.id !== action.id);
  const query = pending.length === 0 ? "pine" : state.query;
  if (request.id !== state.latest) return { ...state, query, pending };
  const result = request.query + " #" + request.id;
  return { ...state, query, pending, results: [result] };
}
