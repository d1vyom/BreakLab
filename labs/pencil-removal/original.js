function step(state, action) {
  if (action.type === "add") {
    state.cart[action.sku]++;
    state.saved = { ...state.cart };
  } else if (action.type === "remove" && state.cart[action.sku] > 0) {
    const key = action.sku === "pencil" ? "notebook" : action.sku;
    if (state.cart[key] > 0) {
      state.cart[key]--;
      state.saved = { ...state.cart };
    }
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { ...state.saved };
  }
  return state;
}
