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
    return {
      ...state,
      query: "",
      latest: null,
      results: [],
    };
  }

  const request = state.pending.find((item) => item.id === action.id);

  if (!request) {
    return state;
  }
  // WRONG ALTERNATIVE: also removes older unrelated requests.
  const pending = state.pending.filter((item) => item.id > action.id);

  if (request.id !== state.latest) {
    return { ...state, pending };
  }

  const result = request.query + " #" + request.id;

  return { ...state, pending, results: [result] };
}
