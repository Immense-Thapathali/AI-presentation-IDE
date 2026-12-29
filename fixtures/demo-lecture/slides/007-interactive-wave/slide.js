const draw = () => {
  const width = canvas.width;
  const height = canvas.height;
  const centerY = height * 0.53;
  const left = width * 0.08;
  const right = width * 0.92;
  const span = right - left;

  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#27324a';
  ctx.lineWidth = 1;
  for (let x = left; x <= right; x += span / 8) {
    ctx.beginPath();
    ctx.moveTo(x, height * 0.18);
    ctx.lineTo(x, height * 0.82);
    ctx.stroke();
  }
  for (let y = height * 0.2; y <= height * 0.8; y += height * 0.1) {
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#76839e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left, centerY);
  ctx.lineTo(right, centerY);
  ctx.stroke();

  ctx.strokeStyle = '#42d4f4';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let x = 0; x <= span; x += 2) {
    const angle = (x / span) * Math.PI * 2 * parameters.frequency + parameters.phase;
    const y = centerY - Math.sin(angle) * parameters.amplitude * height * 0.26;
    if (x === 0) ctx.moveTo(left + x, y);
    else ctx.lineTo(left + x, y);
  }
  ctx.stroke();

  ctx.fillStyle = '#d9e3f2';
  ctx.font = '24px sans-serif';
  ctx.fillText('y(x) = A sin(2 pi f x + phase)', left, height * 0.12);
  ctx.font = '18px sans-serif';
  ctx.fillStyle = '#9eabc2';
  ctx.fillText(
    `Amplitude ${parameters.amplitude.toFixed(2)}   Frequency ${parameters.frequency.toFixed(2)}   Phase ${parameters.phase.toFixed(2)}`,
    left,
    height * 0.9,
  );
};

draw();
self.onParametersChanged = draw;
