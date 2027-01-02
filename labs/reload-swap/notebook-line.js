function step(state, action) {
  if (action.type === "add") {
    state.cart[action.sku]++;
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = {
      notebook: state.saved.notebook,
      pencil: state.saved.notebook,
    };
  }
  return state;
}
