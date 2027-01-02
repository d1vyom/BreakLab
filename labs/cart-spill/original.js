function step(state, action) {
  if (action.type === "add") {
    const other = action.sku === "notebook" ? "pencil" : "notebook";
    if (state.cart[action.sku] < 20) {
      state.cart[action.sku]++;
    } else {
      state.cart[other] = Math.min(20, state.cart[other] + 1);
    }
    state.saved = { ...state.cart };
  } else if (action.type === "remove" && state.cart[action.sku] > 0) {
    state.cart[action.sku]--;
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { ...state.saved };
  }
  return state;
}
