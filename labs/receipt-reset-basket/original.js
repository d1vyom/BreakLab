function step(state, action) {
  // All amounts are in paise.
  if (action.type === "subtotal") {
    return { ...state, subtotal: action.value, discount: 0 };
  }
  if (action.type === "code") {
    return { ...state, code: action.value, discount: 0 };
  }
  const resetSubtotal = 49900;
  const eligible = state.code === "SAVE10" && resetSubtotal >= 50000;
  return {
    ...state,
    subtotal: resetSubtotal,
    discount: eligible ? resetSubtotal / 10 : 0,
  };
}
