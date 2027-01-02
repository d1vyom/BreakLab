function step(state, action) {
  if (action.type === "add") {
    state.cart[action.sku]++;
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    if (state.saved.notebook && state.saved.pencil) state.cart = { ...state.saved };
    else state.cart = { notebook: 0, pencil: 0 };
  }
  return state;
}
