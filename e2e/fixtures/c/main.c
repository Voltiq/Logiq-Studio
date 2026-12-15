#include <stdio.h>

int main(void) {
    int n = 0;
    printf("Number? ");
    fflush(stdout);
    if (scanf("%d", &n) != 1) return 1;
    printf("Twice: %d\n", n * 2);
    return 0;
}
