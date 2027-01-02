function step(state, action) {
  // All amounts are in paise.
  if (action.type === "subtotal") {
    return { ...state, subtotal: action.value, discount: 0 };
  }
  if (action.type === "code") {
    return { ...state, code: action.value, discount: 0 };
  }
  const baseSubtotal = 49900;
  const eligible = state.code === "SAVE10" && baseSubtotal >= 50000;
  return {
    ...state,
    discount: eligible ? baseSubtotal / 10 : 0,
  };
}
