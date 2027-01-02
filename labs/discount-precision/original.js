function step(state, action) {
  // All amounts are in paise.
  if (action.type === "subtotal") {
    return { ...state, subtotal: action.value, discount: 0 };
  }
  if (action.type === "code") {
    return { ...state, code: action.value, discount: 0 };
  }
  const eligible = state.code === "SAVE10" && state.subtotal >= 50000;
  return {
    ...state,
    discount: eligible ? Math.floor(state.subtotal / 1000) * 100 : 0,
  };
}
