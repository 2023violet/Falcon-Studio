#include "ls.h"
void ls_init(struct ls *s, unsigned n) { memset(s, 0, sizeof *s); s->n = n; }
/* One Givens sweep: rotate the row into the triangle; what is left of y is residual. */
void ls_add(struct ls *s, const float *x, float y)
{
    float w[LS_N + 1];
    for (unsigned k = 0; k < s->n; ++k) { w[k] = x[k]; s->norm2[k] += x[k] * x[k]; }
    w[s->n] = y;
    for (unsigned k = 0; k < s->n; ++k) {
        if (w[k] == 0.0f) continue;
        const float d = sqrtf(s->r[k][k] * s->r[k][k] + w[k] * w[k]);
        const float c = s->r[k][k] / d, g = w[k] / d;
        for (unsigned j = k; j <= s->n; ++j) {
            const float a = s->r[k][j], b = w[j];
            s->r[k][j] = c * a + g * b;
            w[j] = c * b - g * a;
        }
    }
    s->rss += w[s->n] * w[s->n];
    s->rows++;
}
/* First n columns only (drop a term by using fewer columns). Returns the normalized Gram determinant. */
float ls_solve(const struct ls *s, unsigned n, float *theta, float *rss)
{
    float excitation = 1.0f, extra = 0.0f;
    for (unsigned k = 0; k < n; ++k) {
        if (!(s->norm2[k] > 0.0f)) return 0.0f;
        excitation *= s->r[k][k] * s->r[k][k] / s->norm2[k];
    }
    for (unsigned k = n; k-- > 0;) {
        float v = s->r[k][s->n];
        for (unsigned j = k + 1; j < n; ++j) v -= s->r[k][j] * theta[j];
        theta[k] = v / s->r[k][k];
    }
    for (unsigned k = n; k < s->n; ++k) extra += s->r[k][s->n] * s->r[k][s->n];
    *rss = s->rss + extra;
    return excitation;
}
