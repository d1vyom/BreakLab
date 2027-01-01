function step(state, action) {
  if (action.type === "add") {
    state.cart = { ...state.cart, [action.sku]: 1 };
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { ...state.saved };
  }
  return state;
}
