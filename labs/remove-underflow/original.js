function step(state, action) {
  if (action.type === "add") {
    if (state.cart[action.sku] < 20) state.cart[action.sku]++;
    state.saved = { ...state.cart };
  } else if (action.type === "remove") {
    if (state.cart[action.sku] === 0) state.cart[action.sku] = 20;
    else state.cart[action.sku]--;
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { ...state.saved };
  }
  return state;
}
