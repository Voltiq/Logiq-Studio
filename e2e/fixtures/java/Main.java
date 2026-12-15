import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Counter c = new Counter();
        for (int i = 1; i <= 2; i++) {
            c.add(i);
        }
        System.out.println("Total: " + c.total());
        Scanner in = new Scanner(System.in);
        System.out.print("Name? ");
        String name = in.nextLine();
        System.out.println("Grüße, " + name + "!");
    }
}
