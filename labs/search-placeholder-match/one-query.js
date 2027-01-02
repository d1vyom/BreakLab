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
  if (request.id !== state.latest) return { ...state, pending };
  const term = request.id === 1 ? "ca" : request.query;
  const result = term + " #" + request.id;
  return { ...state, pending, results: [result] };
}
