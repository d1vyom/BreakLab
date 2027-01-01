function step(state, action) {
  if (action.type === "add") {
    state.cart = {
      notebook:
        action.sku === "notebook" ? state.cart.notebook + 1 : 0,
      pencil: action.sku === "pencil" ? state.cart.pencil + 1 : 0,
    };
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { ...state.saved };
  }
  return state;
}
