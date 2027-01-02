function step(state, action) {
  // Amounts are in paise.
  if (action.type === "subtotal") {
    return { ...state, subtotal: action.value, discount: 0 };
  }
  if (action.type === "code") {
    return { ...state, subtotal: action.value === "SAVE10" ? state.subtotal : 49900, code: action.value, discount: 0 };
  }
  const eligible = state.code === "SAVE10" && state.subtotal >= 50000;
  return { ...state, discount: eligible ? state.subtotal / 10 : 0 };
}
