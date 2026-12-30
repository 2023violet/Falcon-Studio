#include <math.h>
#include <stdbool.h>
#include <string.h>
#define LS_N 3
struct ls { float r[LS_N][LS_N + 1]; float norm2[LS_N]; float rss; unsigned rows; unsigned n; };
void ls_init(struct ls *s, unsigned n);
void ls_add(struct ls *s, const float *x, float y);
float ls_solve(const struct ls *s, unsigned n, float *theta, float *rss);
