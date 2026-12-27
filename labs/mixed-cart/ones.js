function step(state, action) {
  if (action.type === "add") {
    state.cart[action.sku]++;
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    const { notebook, pencil } = state.saved;
    state.cart =
      notebook && pencil ? { notebook: 1, pencil: 1 } : { notebook, pencil };
  }
  return state;
}
