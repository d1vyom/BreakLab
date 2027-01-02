function step(state, action) {
  // All amounts are in paise.
  if (action.type === "subtotal") {
    return { ...state, subtotal: action.value, discount: 0 };
  }
  if (action.type === "code") {
    const code = state.code === action.value ? "" : action.value;
    return { ...state, code, discount: 0 };
  }
  const eligible = state.code === "SAVE10" && state.subtotal >= 50000;
  return { ...state, discount: eligible ? state.subtotal / 10 : 0 };
}
