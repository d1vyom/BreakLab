function step(state, action) {
  if (action.type === "search") {
    const { id, query } = action;
    return {
      query,
      latest: id,
      pending: [...state.pending, { id, query }],
      results: state.results,
    };
  }
  if (action.type === "clear") {
    return { ...state, query: "", latest: null, results: [] };
  }
  const request = state.pending.find((item) => item.id === action.id);
  const pending = state.pending.filter((item) => item.id !== action.id);
  const result = request.query + " #" + request.id;
  const results = [];
  for (const item of [...state.results, result, result]) {
    const query = item.split(" #")[0];
    if (!results.some((seen) => seen.split(" #")[0] === query)) {
      results.push(item);
    }
  }
  return { ...state, pending, results };
}