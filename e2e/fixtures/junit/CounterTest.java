import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class CounterTest {

    @Test
    @DisplayName("adds up")
    void adds() {
        Counter c = new Counter();
        c.add(2);
        c.add(3);
        System.out.println("total is " + c.total());
        assertEquals(5, c.total());
    }

    @Test
    void wrong() {
        assertEquals(4, new Counter().total(), "an empty counter");
    }
}
