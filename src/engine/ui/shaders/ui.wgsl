struct UiUniforms {
  viewport: vec4<f32>,
};

@group(0) @binding(0) var<uniform> ui: UiUniforms;
@group(0) @binding(1) var glyphAtlas: texture_2d<f32>;
@group(0) @binding(2) var glyphSampler: sampler;

struct RectVertex {
  @builtin(position) position: vec4<f32>,
  @location(0) local: vec2<f32>,
  @location(1) size: vec2<f32>,
  @location(2) style: vec4<f32>,
  @location(3) fillColor: vec4<f32>,
  @location(4) borderColor: vec4<f32>,
};

struct TextVertex {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
};

fn quadPosition(index: u32) -> vec2<f32> {
  let quad = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 1.0), vec2<f32>(0.0, 1.0),
  );
  return quad[index];
}

fn clipFromPixels(pixel: vec2<f32>) -> vec4<f32> {
  return vec4<f32>(pixel.x / ui.viewport.x * 2.0 - 1.0, 1.0 - pixel.y / ui.viewport.y * 2.0, 0.0, 1.0);
}

@vertex
fn rectVs(
  @builtin(vertex_index) vertexIndex: u32,
  @location(0) bounds: vec4<f32>,
  @location(1) style: vec4<f32>,
  @location(2) fillColor: vec4<f32>,
  @location(3) borderColor: vec4<f32>,
) -> RectVertex {
  let q = quadPosition(vertexIndex);
  var output: RectVertex;
  output.position = clipFromPixels(bounds.xy + q * bounds.zw);
  output.local = q * bounds.zw;
  output.size = bounds.zw;
  output.style = style;
  output.fillColor = fillColor;
  output.borderColor = borderColor;
  return output;
}

fn roundedDistance(point: vec2<f32>, size: vec2<f32>, radius: f32) -> f32 {
  let halfSize = size * 0.5;
  let q = abs(point - halfSize) - halfSize + vec2<f32>(radius);
  return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

@fragment
fn rectFs(input: RectVertex) -> @location(0) vec4<f32> {
  let radius = clamp(input.style.x, 0.0, min(input.size.x, input.size.y) * 0.5);
  let borderWidth = clamp(input.style.y, 0.0, radius + 1.0);
  let outerDistance = roundedDistance(input.local, input.size, radius);
  let outerAa = max(fwidth(outerDistance), 0.65);
  let outer = 1.0 - smoothstep(-outerAa, outerAa, outerDistance);
  let innerSize = max(input.size - vec2<f32>(borderWidth * 2.0), vec2<f32>(1.0));
  let innerPoint = input.local - vec2<f32>(borderWidth);
  let innerRadius = max(0.0, radius - borderWidth);
  let innerDistance = roundedDistance(innerPoint, innerSize, innerRadius);
  let innerAa = max(fwidth(innerDistance), 0.65);
  let inner = 1.0 - smoothstep(-innerAa, innerAa, innerDistance);
  let border = max(0.0, outer - inner);
  let shadowDistance = max(0.0, outerDistance);
  let shadow = (1.0 - smoothstep(0.0, max(input.style.z, 0.001), shadowDistance)) * input.style.w * (1.0 - outer);
  let bodyAlpha = input.fillColor.a * inner + input.borderColor.a * border;
  let alpha = bodyAlpha + shadow * (1.0 - bodyAlpha);
  let rgb = input.fillColor.rgb * input.fillColor.a * inner + input.borderColor.rgb * input.borderColor.a * border;
  return vec4<f32>(rgb, alpha);
}

@vertex
fn textVs(
  @builtin(vertex_index) vertexIndex: u32,
  @location(0) bounds: vec4<f32>,
  @location(1) uvRect: vec4<f32>,
  @location(2) color: vec4<f32>,
  @location(3) atlasSize: vec4<f32>,
) -> TextVertex {
  let q = quadPosition(vertexIndex);
  var output: TextVertex;
  output.position = clipFromPixels(bounds.xy + q * bounds.zw);
  output.uv = (uvRect.xy + q * uvRect.zw) / atlasSize.xy;
  output.color = color;
  return output;
}

@fragment
fn textFs(input: TextVertex) -> @location(0) vec4<f32> {
  let distance = textureSample(glyphAtlas, glyphSampler, input.uv).r;
  let aa = max(fwidth(distance), 0.035);
  let coverage = smoothstep(0.5 - aa, 0.5 + aa, distance);
  let alpha = input.color.a * coverage;
  return vec4<f32>(input.color.rgb * alpha, alpha);
}
