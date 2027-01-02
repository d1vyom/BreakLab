function step(state, action) {
  const cart = { ...state.cart };
  const saved = { ...state.saved };
  if (action.type === "add") {
    cart[action.sku] += 1;
    saved[action.sku] += 1;
  } else if (action.type === "clear") {
    cart.notebook = 0;
    cart.pencil = 0;
    saved.notebook = 0;
    saved.pencil = 0;
  } else if (action.type === "reload") {
    return { ...state, cart: { ...saved } };
  }
  return { ...state, cart, saved };
}
